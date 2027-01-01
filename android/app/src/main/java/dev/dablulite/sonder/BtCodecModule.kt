package dev.dablulite.sonder

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothCodecConfig
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothManager
import android.content.Context
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import dev.dablulite.sonder.codec.A2dpCodecMethods
import dev.dablulite.sonder.codec.BluetoothCodecConfigCompat
import dev.dablulite.sonder.codec.BluetoothCodecStatusCompat
import dev.dablulite.sonder.codec.CodecCatalog
import dev.dablulite.sonder.codec.CodecConfigFactory
import dev.dablulite.sonder.codec.CodecUtil
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

/**
 * React Native bridge for A2DP codec control (query + switch) against the *currently
 * connected* classic-A2DP headset.
 *
 * The whole feature rides on hidden/system-only API, so every lookup is cached and every
 * missing method degrades into a typed error instead of a crash. Full behaviour (query flow,
 * apply strategies, timings, error table) is described in
 * `bit-depth-sample-rate-switching.md`; the reflection helpers live in `codec/`.
 *
 * Settings (SharedPreferences, file `bt_codec`) — all optional, defaults are inert:
 *  - `codec_change_cooldown_ms`        global cooldown, defer + re-queue (default 0)
 *  - `intermediate_codec_execution_ms` gap between primer/step configs, floor 250 (default 250)
 *  - `sample_rate_hop_gap_ms`          gap after a hop config (default 250)
 *  - `two_step_enabled`                push a cs1=0 config before the target (default false)
 *  - `force_playback_enabled`          push a differing "primer" config first (default false)
 *  - `sample_rate_hop_enabled`         hop to a fallback codec to force a rate change (default false)
 */
class BtCodecModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {
    companion object {
        private const val TAG = CodecUtil.TAG

        /** Settings */
        private const val PREFS = "bt_codec"
        private const val KEY_COOLDOWN_MS = "codec_change_cooldown_ms"
        private const val KEY_STEP_GAP_MS = "intermediate_codec_execution_ms"
        private const val KEY_HOP_GAP_MS = "sample_rate_hop_gap_ms"
        private const val KEY_TWO_STEP = "two_step_enabled"
        private const val KEY_FORCE = "force_playback_enabled"
        private const val KEY_HOP = "sample_rate_hop_enabled"

        /** Timings — §5.4 */
        private const val MIN_STEP_GAP_MS = 250L
        private const val FINAL_SETTLE_MS = 250L
        private const val HD_REAPPLY_MS = 2500L
        private const val HD_REAPPLY_EXTRA_STEPS_MS = 4000L
        private const val EXTRA_STEP_COOLDOWN_FLOOR_MS = 250L
        private const val EXTRA_STEP_HOP_COOLDOWN_FLOOR_MS = 1000L

        /** Error codes surfaced to JS */
        private const val ERR_UNSUPPORTED = "UNSUPPORTED"
        private const val ERR_NO_A2DP = "NO_A2DP"
        private const val ERR_NO_DEVICE = "NO_DEVICE"
        private const val ERR_NO_STATUS = "NO_STATUS"
        private const val ERR_NO_CODEC_CONFIG = "NO_CODEC_CONFIG"
        private const val ERR_UNSUPPORTED_FORMAT = "UNSUPPORTED_FORMAT"
        private const val ERR_APPLY_FAILED = "APPLY_FAILED"
    }

    override fun getName() = "BtCodecModule"

    private var a2dp: BluetoothA2dp? = null
    private val pendingPromises = mutableListOf<Promise>()
    private val prefs by lazy {
        reactApplicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    }

    /** One worker thread: applies are sequenced and cancellable (new request supersedes old). */
    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "BtCodecWorker") }
    private val applyGeneration = AtomicLong(0)
    private var lastChangeAt = 0L

    private val adapter: BluetoothAdapter?
        get() = try {
            @Suppress("DEPRECATION")
            BluetoothAdapter.getDefaultAdapter()
        } catch (t: Throwable) {
            Log.w(TAG, "BluetoothAdapter unavailable", t)
            null
        }

    private val profileListener = object : BluetoothProfile.ServiceListener {
        override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
            if (profile == BluetoothProfile.A2DP) {
                a2dp = proxy as BluetoothA2dp
                // Resolve every waiter — connect() may be called again while a
                // previous call is still pending (e.g. on each headset connect).
                val queued = synchronized(pendingPromises) {
                    val copy = pendingPromises.toList()
                    pendingPromises.clear()
                    copy
                }
                queued.forEach { it.resolve(true) }
            }
        }

        override fun onServiceDisconnected(profile: Int) {
            if (profile == BluetoothProfile.A2DP) a2dp = null
        }
    }

    // ── Profile proxy ────────────────────────────────────────────────────────

    private fun BluetoothA2dp.firstConnectedDevice(): BluetoothDevice? {
        if (!reactApplicationContext.hasBluetoothConnectPermission()) return null
        return try {
            connectedDevices.firstOrNull()
        } catch (_: SecurityException) {
            null
        }
    }

    @ReactMethod
    fun connect(promise: Promise) {
        if (!reactApplicationContext.hasBluetoothConnectPermission()) {
            return promise.reject("NO_PERM", "BLUETOOTH_CONNECT permission not granted")
        }
        val adapter = adapter ?: run {
            promise.reject("NO_ADAPTER", "No Bluetooth adapter")
            return
        }
        // Already bound — resolve immediately so callers never hang.
        if (a2dp != null) {
            promise.resolve(true)
            return
        }
        synchronized(pendingPromises) { pendingPromises.add(promise) }
        try {
            adapter.getProfileProxy(reactApplicationContext, profileListener, BluetoothProfile.A2DP)
        } catch (t: Throwable) {
            Log.w(TAG, "getProfileProxy failed", t)
            val queued = synchronized(pendingPromises) {
                val copy = pendingPromises.toList()
                pendingPromises.clear()
                copy
            }
            queued.forEach { it.reject("PROXY_FAIL", t.message, t) }
        }
    }

    // ── Query ────────────────────────────────────────────────────────────────

    @ReactMethod
    fun getCurrentCodecInfo(promise: Promise) {
        val proxy = a2dp ?: return promise.reject(ERR_NO_A2DP, "Call connect() first")
        val device = proxy.firstConnectedDevice()
            ?: return promise.reject(ERR_NO_DEVICE, "No connected A2DP device")

        try {
            val status = A2dpCodecMethods.getCodecStatus(proxy, device)
                ?: return promise.reject(ERR_NO_STATUS, "getCodecStatus returned null")
            val cfg = BluetoothCodecStatusCompat.getCodecConfig(status)
                ?: return promise.reject(ERR_NO_CODEC_CONFIG, "codecConfig returned null")
            // cfg.sampleRate/bitsPerSample are bitmask flags (e.g. 0x1, 0x2, 0x4), not raw Hz/bits.
            // codecType is the vendor stack's runtime int — never an AOSP LHDC constant.
            val identity = CodecCatalog.identityOf(cfg)
            val map = Arguments.createMap().apply {
                putInt("codecType", identity.type)
                putString("codecName", identity.name)
                identity.codecId?.let { putDouble("codecId", it.toDouble()) }
                putBoolean("vendor", identity.vendor)
                putInt("sampleRate", CodecUtil.sampleRateToHz(cfg.sampleRate))
                putInt("bitsPerSample", CodecUtil.bitsPerSampleToDepth(cfg.bitsPerSample))
                putInt("channelMode", cfg.channelMode)
                putBoolean("leAudioActive", isLeAudioActive())
            }
            Log.i(TAG, "getCodec -> ${CodecUtil.describe(cfg)}")
            promise.resolve(map)
        } catch (e: NoSuchMethodError) {
            Log.w(TAG, "getCurrentCodecInfo hidden API missing", e)
            promise.reject(ERR_UNSUPPORTED, "Codec control is not supported on this device")
        } catch (t: Throwable) {
            Log.w(TAG, "getCurrentCodecInfo failed", t)
            promise.reject("CODEC_STATUS_UNAVAILABLE", rootCauseMessage(t))
        }
    }

    /**
     * Supported sample rates / bit depths / channel modes for the connected device.
     *
     * `selectable` is what can be chosen *right now* (the UI must use it); `local` is what the
     * phone/stack supports in general. Each entry carries both the raw mask and the decoded
     * option values (Hz / bit depths) so JS never touches bit flags.
     */
    @ReactMethod
    fun getCodecCapabilities(promise: Promise) {
        val proxy = a2dp
        val device = proxy?.firstConnectedDevice()

        val out = Arguments.createMap().apply {
            putBoolean("connected", device != null)
            putBoolean("leAudioActive", isLeAudioActive())
            putBoolean("supported", A2dpCodecMethods.isSupported)
            putInt("currentCodecType", -1)
            putArray("selectable", Arguments.createArray())
            putArray("local", Arguments.createArray())
        }

        if (proxy == null || device == null) {
            promise.resolve(out)
            return
        }

        try {
            val status = A2dpCodecMethods.getCodecStatus(proxy, device)
            if (status == null) {
                promise.resolve(out)
                return
            }
            val current = BluetoothCodecStatusCompat.getCodecConfig(status)
            val selectable = BluetoothCodecStatusCompat.getSelectableCapabilities(status)
            val local = BluetoothCodecStatusCompat.getLocalCapabilities(status)

            out.putInt("currentCodecType", current?.let { CodecCatalog.typeOf(it) } ?: -1)
            current?.let { out.putString("currentCodecName", CodecCatalog.nameOf(it)) }
            out.putArray("selectable", capabilityArray(selectable))
            out.putArray("local", capabilityArray(local))
            Log.i(
                TAG,
                "updateCodecState dev=${device.address} current=${CodecUtil.describe(current)} " +
                    "status=${selectable.size}/${local.size} caps",
            )
            Log.i(
                TAG,
                "codec types: " + CodecCatalog.entries(selectable).joinToString { entry ->
                    "${entry.identity.name}=${entry.identity.type}" +
                        (entry.identity.codecId?.let { "(${CodecCatalog.formatId(it)})" } ?: "")
                },
            )
            promise.resolve(out)
        } catch (e: NoSuchMethodError) {
            Log.w(TAG, "getCodecCapabilities hidden API missing", e)
            promise.reject(ERR_UNSUPPORTED, "Codec control is not supported on this device")
        } catch (t: Throwable) {
            Log.w(TAG, "getCodecCapabilities failed", t)
            promise.reject("CODEC_STATUS_UNAVAILABLE", rootCauseMessage(t))
        }
    }

    // ── Apply (switch sample rate / bit depth) ───────────────────────────────

    /**
     * Push a codec config whose sample rate / bit depth match the given *raw* track values
     * (e.g. 96000 / 24 — not the bitmask flags).
     *
     * Never changes the codec type: the request is only applied when the **currently active**
     * codec advertises both values in its selectable capabilities, so an AAC/SBC/aptX headset
     * can never be switched onto LDAC. Resolves with the actual outcome (see §5.5) — the
     * read-back state, not the request, decides `verified`.
     */
    @ReactMethod
    fun applyPreferredParams(sampleRate: Int, bitsPerSample: Int, promise: Promise) {
        val proxy = a2dp ?: return promise.reject(ERR_NO_A2DP, "Call connect() first")
        val device = proxy.firstConnectedDevice()
            ?: return promise.reject(ERR_NO_DEVICE, "No connected A2DP device")

        val srFlag = CodecUtil.hzToSampleRateFlag(sampleRate)
        val bitsFlag = CodecUtil.depthToBitsFlag(bitsPerSample)
        if (srFlag == 0 || bitsFlag == 0) {
            promise.reject(ERR_UNSUPPORTED_FORMAT, "No matching codec flag for $sampleRate/$bitsPerSample")
            return
        }

        // A newer request supersedes anything still in flight.
        val generation = applyGeneration.incrementAndGet()
        worker.execute {
            try {
                applyOnWorker(proxy, device, srFlag, bitsFlag, promise, generation)
            } catch (e: NoSuchMethodError) {
                Log.w(TAG, "setCodec ignored: hidden API missing", e)
                safeReject(promise, ERR_UNSUPPORTED, "Codec control is not supported on this device")
            } catch (t: Throwable) {
                Log.w(TAG, "applyPreferredParams failed", t)
                safeReject(promise, ERR_APPLY_FAILED, rootCauseMessage(t))
            }
        }
    }

    private fun applyOnWorker(
        proxy: BluetoothA2dp,
        device: BluetoothDevice,
        srFlag: Int,
        bitsFlag: Int,
        promise: Promise,
        generation: Long,
    ) {
        if (isLeAudioActive()) {
            Log.i(TAG, "setCodec ignored: LE Audio device active")
            safeResolve(promise, result(applied = false, skipped = "LE_AUDIO"))
            return
        }
        if (!A2dpCodecMethods.isSupported) {
            safeReject(promise, ERR_UNSUPPORTED, "Codec control is not supported on this device")
            return
        }

        val status = A2dpCodecMethods.getCodecStatus(proxy, device)
            ?: return safeReject(promise, ERR_NO_STATUS, "Could not read codec status")
        val current = BluetoothCodecStatusCompat.getCodecConfig(status)
            ?: return safeReject(promise, ERR_NO_CODEC_CONFIG, "Could not read current codec config")

        // The active codec's type is a runtime value. Vendor codecs (LHDC V5, L2HC, …) have no
        // AOSP constant, so never substitute a guessed int here.
        val currentIdentity = CodecCatalog.identityOf(current)

        // Only the *active* codec is ever touched — the selectable list tells us whether it
        // can host the requested format at all. Match by codec id / normalized name before
        // falling back to the legacy int.
        val selectable = BluetoothCodecStatusCompat.getSelectableCapabilities(status)
            .ifEmpty { BluetoothCodecStatusCompat.getLocalCapabilities(status) }
        val entry = CodecCatalog.findEntryFor(selectable, currentIdentity)?.config
        if (entry == null) {
            Log.i(
                TAG,
                "setCodec skipped: no capability entry for codec ${currentIdentity.name}(${currentIdentity.type})",
            )
            safeResolve(promise, result(applied = false, skipped = "NO_CAPABILITIES"))
            return
        }
        if (entry.sampleRate and srFlag == 0 || entry.bitsPerSample and bitsFlag == 0) {
            Log.i(
                TAG,
                "setCodec skipped: codec ${currentIdentity.name}(${currentIdentity.type}) does not advertise " +
                    "sr=$srFlag bps=$bitsFlag (entry sr=${entry.sampleRate} bps=${entry.bitsPerSample})"
            )
            safeResolve(promise, result(applied = false, skipped = "UNSUPPORTED_FORMAT"))
            return
        }

        // Global cooldown (§5.4) — defer (never drop) the request by the remaining time.
        val cooldownMs = prefs.getLong(KEY_COOLDOWN_MS, 0L).coerceAtLeast(0L)
        val deferredMs = cooldownMs - (System.currentTimeMillis() - lastChangeAt)
        if (deferredMs > 0) {
            Log.i(TAG, "change deferred ${deferredMs}ms by cooldown (manual=false)")
            if (!sleepCancellable(deferredMs, generation)) {
                safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                return
            }
        }

        val srHz = CodecUtil.sampleRateToHz(srFlag)
        val bitDepth = CodecUtil.bitsPerSampleToDepth(bitsFlag)
        val channelMode =
            if (current.channelMode != 0) current.channelMode else CodecUtil.CHANNEL_MODE_STEREO
        // The reference implementation pushes CODEC_PRIORITY_HIGHEST for every config it
        // builds (lhdcv5-codec-type-priority.md §2): 1_000_000 = "force this codec to win
        // selection". We only ever target the already-active codec, so this cannot steal the
        // link from another codec — it just stops the stack from ignoring the request.
        val priority = CodecConfigFactory.CODEC_PRIORITY_HIGHEST
        val target = BluetoothCodecConfigCompat.buildConfig(
            currentIdentity.type, priority, srFlag, bitsFlag, channelMode, current.codecSpecific1,
            current.codecSpecific2, current.codecSpecific3, current.codecSpecific4,
            source = current, // framework config for this codec — vendor types need it (see compat layer)
        ) ?: return safeReject(promise, ERR_UNSUPPORTED, "Cannot construct a codec config on this device")

        val twoStep = prefs.getBoolean(KEY_TWO_STEP, false)
        val forcePrimer = prefs.getBoolean(KEY_FORCE, false)
        val hopEnabled = prefs.getBoolean(KEY_HOP, false)
        val hopCodec = if (hopEnabled) {
            CodecConfigFactory.pickSampleRateHopCodec(selectable, currentIdentity.type)
        } else {
            null
        }
        Log.i(
            TAG,
            "setCodec start type=${currentIdentity.name}(${currentIdentity.type}) sr=$srFlag bps=$bitsFlag " +
                "cm=$channelMode cs1=${current.codecSpecific1} force=$forcePrimer twoStep=$twoStep " +
                "hop=${hopCodec != null}"
        )

        if (current.sampleRate == srFlag && current.bitsPerSample == bitsFlag) {
            Log.i(TAG, "setCodec skipped: already at $srFlag/$bitsFlag")
            safeResolve(
                promise,
                result(
                    applied = false, verified = true, skipped = "UNCHANGED", strategy = "none",
                    codecType = currentIdentity.type, codecName = currentIdentity.name,
                    sampleRateHz = srHz, bitDepth = bitDepth,
                ),
            )
            return
        }

        val stepGapMs = prefs.getLong(KEY_STEP_GAP_MS, MIN_STEP_GAP_MS).coerceAtLeast(MIN_STEP_GAP_MS)
        val hopGapMs = prefs.getLong(KEY_HOP_GAP_MS, MIN_STEP_GAP_MS).coerceAtLeast(MIN_STEP_GAP_MS)
        var strategy = "plain"
        var usedExtraSteps = false

        when {
            hopCodec != null -> {
                val hopCfg = CodecConfigFactory.generate(
                    hopCodec, CodecConfigFactory.CODEC_PRIORITY_HIGHEST,
                    0, 0, 0, 0, alt = null, inheritWhenZero = false,
                )
                if (hopCfg == null) {
                    // No hop config → fall through to a single-shot push of the real target.
                    Log.i(TAG, "sample-rate hop unavailable, pushing target directly")
                } else {
                    strategy = "hop"
                    usedExtraSteps = true
                    Log.i(TAG, "sample-rate hop via codec=$hopCodec config=${CodecUtil.describe(hopCfg)}")
                    if (!pushCancellable(proxy, device, hopCfg, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                    if (!sleepCancellable(hopGapMs, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                }
            }
            forcePrimer -> {
                val primer = CodecConfigFactory.pickPrimer(entry, target, priority)
                if (primer == null) {
                    Log.i(TAG, "force-playback primer unavailable, pushing target directly")
                } else {
                    strategy = "primer"
                    usedExtraSteps = true
                    Log.i(TAG, "force-playback primer=${CodecUtil.describe(primer)} target=${CodecUtil.describe(target)}")
                    if (!pushCancellable(proxy, device, primer, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                    if (!sleepCancellable(stepGapMs, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                }
            }
            twoStep -> {
                val first = CodecConfigFactory.generate(
                    currentIdentity.type, priority, srFlag, bitsFlag, channelMode,
                    codecSpecific1 = 0, alt = entry, inheritWhenZero = true, source = current,
                )
                strategy = "two-step"
                usedExtraSteps = true
                if (first != null) {
                    Log.i(TAG, "two-step first=${CodecUtil.describe(first)}")
                    if (!pushCancellable(proxy, device, first, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                    if (!sleepCancellable(stepGapMs, generation)) {
                        safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                        return
                    }
                }
            }
        }

        Log.i(TAG, "setCodec config=${CodecUtil.describe(target)}")
        if (!pushCancellable(proxy, device, target, generation)) {
            safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
            return
        }

        // Cooldown starts only once the sequence finished — extra steps extend it (§5.4).
        val floor = when {
            usedExtraSteps && hopCodec != null -> EXTRA_STEP_HOP_COOLDOWN_FLOOR_MS
            usedExtraSteps -> EXTRA_STEP_COOLDOWN_FLOOR_MS
            else -> 0L
        }
        lastChangeAt = System.currentTimeMillis() + (cooldownMs.coerceAtLeast(floor))

        if (!sleepCancellable(FINAL_SETTLE_MS, generation)) {
            safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
            return
        }

        // §5.5 — read back the *actual* state; never claim success for a change the stack ignored.
        var verified = verify(proxy, device, srFlag, bitsFlag)
        var readBack = readCurrent(proxy, device)
        if (!verified && CodecCatalog.isHdCodec(currentIdentity)) {
            // HD codecs renegotiate slowly — one follow-up re-apply before giving up.
            val followUp = if (usedExtraSteps) HD_REAPPLY_EXTRA_STEPS_MS else HD_REAPPLY_MS
            Log.i(TAG, "setCodec follow-up re-apply in ${followUp}ms (HD codec)")
            if (!sleepCancellable(followUp, generation)) {
                safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                return
            }
            if (!pushCancellable(proxy, device, target, generation)) {
                safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                return
            }
            if (!sleepCancellable(FINAL_SETTLE_MS, generation)) {
                safeResolve(promise, result(applied = false, skipped = "CANCELLED"))
                return
            }
            verified = verify(proxy, device, srFlag, bitsFlag)
            readBack = readCurrent(proxy, device)
        }

        Log.i(TAG, "setCodec done verified=$verified readBack=${CodecUtil.describe(readBack)}")
        val readBackIdentity = readBack?.let { CodecCatalog.identityOf(it) }
        safeResolve(
            promise,
            result(
                applied = true,
                verified = verified,
                strategy = strategy,
                codecType = readBackIdentity?.type ?: currentIdentity.type,
                codecName = readBackIdentity?.name ?: currentIdentity.name,
                sampleRateHz = CodecUtil.sampleRateToHz(readBack?.sampleRate ?: 0).takeIf { it != 0 } ?: srHz,
                bitDepth = CodecUtil.bitsPerSampleToDepth(readBack?.bitsPerSample ?: 0).takeIf { it != 0 } ?: bitDepth,
            ),
        )
    }

    /** @return false when the request was superseded before the push (caller resolves CANCELLED). */
    private fun pushCancellable(
        proxy: BluetoothA2dp,
        device: BluetoothDevice,
        cfg: BluetoothCodecConfig,
        generation: Long,
    ): Boolean {
        if (generation != applyGeneration.get()) return false
        return try {
            A2dpCodecMethods.setCodecConfigPreference(proxy, device, cfg)
            true
        } catch (t: Throwable) {
            Log.w(TAG, "setCodecConfigPreference failed", t)
            throw t
        }
    }

    /** @return false when the request was superseded mid-sleep (caller resolves CANCELLED). */
    private fun sleepCancellable(ms: Long, generation: Long): Boolean {
        if (generation != applyGeneration.get()) return false
        return try {
            if (ms > 0) Thread.sleep(ms)
            generation == applyGeneration.get()
        } catch (ie: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
    }

    private fun verify(
        proxy: BluetoothA2dp,
        device: BluetoothDevice,
        srFlag: Int,
        bitsFlag: Int,
    ): Boolean {
        val readBack = readCurrent(proxy, device) ?: return false
        val matchesRate =
            readBack.sampleRate == srFlag || CodecUtil.sampleRateToHz(readBack.sampleRate) == CodecUtil.sampleRateToHz(srFlag)
        val matchesBits =
            readBack.bitsPerSample == bitsFlag || CodecUtil.bitsPerSampleToDepth(readBack.bitsPerSample) == CodecUtil.bitsPerSampleToDepth(bitsFlag)
        return matchesRate && matchesBits
    }

    private fun readCurrent(proxy: BluetoothA2dp, device: BluetoothDevice): BluetoothCodecConfig? = try {
        BluetoothCodecStatusCompat.getCodecConfig(A2dpCodecMethods.getCodecStatus(proxy, device))
    } catch (t: Throwable) {
        Log.w(TAG, "read-back failed", t)
        null
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private fun isLeAudioActive(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false
        return try {
            // BluetoothManager.getConnectedDevices is the public path on current SDKs
            // (BluetoothAdapter's copy was dropped from newer android.jar).
            val manager = reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE)
                as? BluetoothManager ?: return false
            manager.getConnectedDevices(BluetoothProfile.LE_AUDIO).isNotEmpty()
        } catch (t: Throwable) {
            false
        }
    }

    private fun capabilityArray(entries: List<BluetoothCodecConfig>) = Arguments.createArray().apply {
        entries.forEach { cfg ->
            val identity = CodecCatalog.identityOf(cfg)
            val map = Arguments.createMap().apply {
                putInt("codecType", identity.type)
                putString("codecName", identity.name)
                identity.codecId?.let { putDouble("codecId", it.toDouble()) }
                putBoolean("vendor", identity.vendor)
                putInt("sampleRateMask", cfg.sampleRate)
                putInt("bitsPerSampleMask", cfg.bitsPerSample)
                putInt("channelModeMask", cfg.channelMode)
                putArray(
                    "sampleRates",
                    intArrayToWritable(CodecUtil.supportedSampleRates(cfg.sampleRate).map { CodecUtil.sampleRateToHz(it) }),
                )
                putArray(
                    "bitsPerSample",
                    intArrayToWritable(CodecUtil.supportedBitsPerSample(cfg.bitsPerSample).map { CodecUtil.bitsPerSampleToDepth(it) }),
                )
                putArray(
                    "channelModes",
                    intArrayToWritable(CodecUtil.supportedChannelModes(cfg.channelMode)),
                )
            }
            pushMap(map)
        }
    }

    private fun intArrayToWritable(values: List<Int>) = Arguments.createArray().apply {
        values.forEach { pushInt(it) }
    }

    private fun result(
        applied: Boolean,
        verified: Boolean = false,
        skipped: String? = null,
        strategy: String = "none",
        codecType: Int = -1,
        codecName: String? = null,
        sampleRateHz: Int = 0,
        bitDepth: Int = 0,
    ): WritableMap = Arguments.createMap().apply {
        putBoolean("applied", applied)
        putBoolean("verified", verified)
        putString("strategy", strategy)
        if (skipped != null) putString("skipped", skipped)
        if (codecType >= 0) putInt("codecType", codecType)
        if (codecName != null) putString("codecName", codecName)
        if (sampleRateHz > 0) putInt("sampleRate", sampleRateHz)
        if (bitDepth > 0) putInt("bitsPerSample", bitDepth)
    }

    /** React promises are thread-safe; a superseded request resolves its own promise, never hangs. */
    private fun safeResolve(promise: Promise, value: WritableMap) {
        try {
            promise.resolve(value)
        } catch (t: Throwable) {
            Log.w(TAG, "resolve failed", t)
        }
    }

    private fun safeReject(promise: Promise, code: String, message: String?) {
        try {
            promise.reject(code, message)
        } catch (t: Throwable) {
            Log.w(TAG, "reject failed ($code)", t)
        }
    }

    private fun rootCauseMessage(t: Throwable): String {
        var cause: Throwable? = t
        while (cause?.cause != null && cause.cause !== cause) {
            cause = cause.cause
        }
        return cause?.message ?: t.message ?: "Unknown error"
    }
}
