package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothCodecConfig
import android.os.Build
import android.util.Log
import java.lang.reflect.Constructor
import java.lang.reflect.Field
import java.lang.reflect.Method

/**
 * `BluetoothCodecConfig` construction.
 *
 * Construction paths (both tried, first one that keeps our codec type wins):
 *  - API >= 33 → the public `BluetoothCodecConfig.Builder` — what the known-working reference
 *    app uses. On newer builds it also carries the extended `BluetoothCodecType`.
 *  - always    → the cached hidden 9-arg constructor (reference app's API < 33 path).
 *
 * Vendor codec types (LHDC V5 and friends) have no AOSP constant and their int is assigned by
 * the stack, so `type` must come from `CodecCatalog` at runtime. Construction may still replace
 * it with `SOURCE_CODEC_TYPE_INVALID` (=1000000); `source` + `restoreCodecType()` are the
 * fallback for that. See the note there.
 *
 * Every lookup is resolved **once**. A null handle means "unsupported on this device" —
 * callers must surface that instead of crashing.
 *
 * See: bit-depth-sample-rate-switching.md §2.3.
 */
object BluetoothCodecConfigCompat {
    private const val TAG = CodecUtil.TAG

    /**
     * The int field(s) holding the codec type. Never trust the name: on an A024 / Android 17
     * build there is no field called `mCodecType` (looked up once — not found), so instead we
     * take every `Int` field and let `restoreCodecType()` discover empirically which one
     * `getCodecType()` actually reads.
     */
    private val intFields: List<Field> by lazy {
        try {
            BluetoothCodecConfig::class.java.declaredFields
                .filter { it.type == Int::class.javaPrimitiveType }
                .onEach { it.isAccessible = true }
        } catch (t: Throwable) {
            emptyList()
        }
    }

    private val extendedCodecTypeField: Field? by lazy {
        try {
            BluetoothCodecConfig::class.java.declaredFields
                .firstOrNull { it.type.name == "android.bluetooth.BluetoothCodecType" }
                ?.apply { isAccessible = true }
        } catch (t: Throwable) {
            null
        }
    }

    /**
     * `BluetoothCodecConfig.Builder.setExtendedCodecType(BluetoothCodecType)` on builds with
     * the flag-gated extended codec API. Resolved reflectively because the class is absent on
     * older runtimes even though we compile against a newer SDK.
     */
    private val builderSetExtendedCodecType: Method? by lazy {
        try {
            BluetoothCodecConfig.Builder::class.java.getMethod(
                "setExtendedCodecType",
                Class.forName("android.bluetooth.BluetoothCodecType"),
            )
        } catch (t: Throwable) {
            null
        }
    }

    private val legacyCtor: Constructor<BluetoothCodecConfig>? by lazy {
        try {
            BluetoothCodecConfig::class.java.getDeclaredConstructor(
                Int::class.javaPrimitiveType, Int::class.javaPrimitiveType, Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType, Int::class.javaPrimitiveType,
                Long::class.javaPrimitiveType, Long::class.javaPrimitiveType,
                Long::class.javaPrimitiveType, Long::class.javaPrimitiveType,
            ).apply { isAccessible = true }
        } catch (t: Throwable) {
            Log.w(TAG, "BluetoothCodecConfig 9-arg constructor not found on this device")
            null
        }
    }

    val isSupported: Boolean
        get() = Build.VERSION.SDK_INT >= 33 || legacyCtor != null

    private var fieldsDumped = false

    /**
     * One-shot diagnostic: hidden-API enforcement silently *removes* restricted fields from
     * `getDeclaredFields()` (our earlier dump showed only the public static constants — no
     * instance state at all), which is why name lookups and the brute-force int scan both came
     * up empty. Re-install the exemptions first, then dump everything actually visible.
     */
    private fun dumpFieldsOnce() {
        if (fieldsDumped) return
        fieldsDumped = true
        dev.dablulite.sonder.HiddenApiBypass.exempt()
        val fields = try {
            BluetoothCodecConfig::class.java.declaredFields
        } catch (t: Throwable) {
            Log.w(TAG, "declaredFields threw", t)
            emptyArray()
        }
        Log.i(
            TAG,
            "BTCC fields(${fields.size}): " + if (fields.isEmpty()) {
                "<none>"
            } else {
                fields.joinToString { f ->
                    "${f.name}:${f.type.simpleName}" +
                        (if (java.lang.reflect.Modifier.isStatic(f.modifiers)) "[s]" else "")
                }
            },
        )
        val named = try {
            BluetoothCodecConfig::class.java.getDeclaredField("mCodecType").let { "found" }
        } catch (t: Throwable) {
            "absent (${t.javaClass.simpleName})"
        }
        Log.i(TAG, "BTCC mCodecType lookup after re-exempt: $named")
    }

    private var parcelDumped = false

    /**
     * One-shot diagnostic for the fallback route: `Parcel` round-trip. If fields stay invisible,
     * the alternative is to clone a framework config through its own `writeToParcel`/`CREATOR`
     * (which does no validation) and patch the sample-rate/bit-depth words in the byte stream.
     * This dumps the serialized int layout of the source config so the offsets are known.
     */
    private fun dumpParcelOnce(source: BluetoothCodecConfig?) {
        if (parcelDumped || source == null) return
        parcelDumped = true
        try {
            val p = android.os.Parcel.obtain()
            source.writeToParcel(p, 0)
            val bytes = p.marshall()
            p.recycle()
            val ints = IntArray(bytes.size / 4) { i ->
                val o = i * 4
                (bytes[o].toInt() and 0xff) or
                    ((bytes[o + 1].toInt() and 0xff) shl 8) or
                    ((bytes[o + 2].toInt() and 0xff) shl 16) or
                    ((bytes[o + 3].toInt() and 0xff) shl 24)
            }
            Log.i(
                TAG,
                "parcel source=${CodecUtil.describe(source)} bytes=${bytes.size} ints=[${ints.joinToString()}]",
            )
        } catch (t: Throwable) {
            Log.w(TAG, "parcel dump failed", t)
        }
    }

    /**
     * @param source a config the *framework* created for this codec (capability entry or the
     *        current config). Required for vendor codec types that the public API rejects —
     *        see the `mCodecType` note above.
     * @return the new config, or `null` when this device exposes neither construction path.
     */
    fun buildConfig(
        type: Int,
        priority: Int,
        sampleRate: Int,
        bitsPerSample: Int,
        channelMode: Int,
        codecSpecific1: Long,
        codecSpecific2: Long = 0,
        codecSpecific3: Long = 0,
        codecSpecific4: Long = 0,
        source: BluetoothCodecConfig? = null,
    ): BluetoothCodecConfig? {
        dumpFieldsOnce()
        dumpParcelOnce(source)

        // Two construction paths, probed rather than assumed: the reference implementation
        // (com.amrg.bluetooth_codec_converter) uses the public `Builder` on API >= 33 and the
        // hidden 9-arg constructor below it — and it *works* on this device, so whichever path
        // returns our type untouched is the one to use. Both are attempted when available; the
        // first result whose codec type survived construction wins. If neither survives,
        // `restoreCodecType()` patches the survivor.
        val candidates = mutableListOf<Pair<String, BluetoothCodecConfig?>>()

        if (Build.VERSION.SDK_INT >= 33) {
            candidates += "builder" to try {
                val builder = BluetoothCodecConfig.Builder()
                // Newer stacks may leave the legacy int as SOURCE_CODEC_TYPE_INVALID and
                // identify vendor codecs only by their extended BluetoothCodecType.
                if (type != CodecCatalog.INVALID_TYPE) builder.setCodecType(type)
                builder
                    .setCodecPriority(priority)
                    .setSampleRate(sampleRate)
                    .setBitsPerSample(bitsPerSample)
                    .setChannelMode(channelMode)
                    .setCodecSpecific1(codecSpecific1)
                    .setCodecSpecific2(codecSpecific2)
                    .setCodecSpecific3(codecSpecific3)
                    .setCodecSpecific4(codecSpecific4)

                // Transplant the framework's BluetoothCodecType so vendor codecs
                // (LHDC V5 etc.) keep the identity the stack actually matches on.
                val extended = CodecCatalog.extendedCodecType(source)
                if (extended != null) {
                    try {
                        builderSetExtendedCodecType?.invoke(builder, extended)
                    } catch (t: Throwable) {
                        Log.w(TAG, "Builder.setExtendedCodecType failed", t)
                    }
                }
                builder.build()
            } catch (t: Throwable) {
                Log.w(TAG, "BluetoothCodecConfig.Builder failed", t)
                null
            }
        }

        legacyCtor?.let { ctor ->
            candidates += "legacyCtor" to try {
                ctor.newInstance(
                    type, priority, sampleRate, bitsPerSample, channelMode,
                    codecSpecific1, codecSpecific2, codecSpecific3, codecSpecific4,
                )
            } catch (t: Throwable) {
                Log.w(TAG, "BluetoothCodecConfig legacy constructor failed", t)
                null
            }
        }

        // Prefer a result that already carries the right codec type / extended codec id;
        // else the first built one.
        val targetCodecId = CodecCatalog.codecIdOf(source)
        fun carriesTarget(cfg: BluetoothCodecConfig?): Boolean {
            if (cfg == null) return false
            if (cfg.codecType == type) return true
            return targetCodecId != null && CodecCatalog.codecIdOf(cfg) == targetCodecId
        }
        val (path, built) = candidates.firstOrNull { carriesTarget(it.second) }
            ?: candidates.firstOrNull { it.second != null }
            ?: (null to null)

        val fixed = built?.also { restoreCodecType(it, type, source) }

        Log.i(
            TAG,
            "buildConfig in type=$type prio=$priority sr=$sampleRate bps=$bitsPerSample ch=$channelMode " +
                "paths=[${candidates.joinToString { "${it.first}=${CodecUtil.describe(it.second)}" }}] " +
                "using=$path -> ${CodecUtil.describe(fixed)} raw=$fixed",
        )
        return fixed
    }

    /**
     * Undo a `SOURCE_CODEC_TYPE_INVALID` substitution: construction paths (the hidden ctor
     * certainly, possibly the Builder) validate against the public codec list (SBC…OPUS, 0–6)
     * and silently replace a vendor type with 1000000, which the stack then ignores as
     * "no codec". Observed on-device:
     * `raw={codecName:null,mCodecType:1000000,mCodecPriority:6002,...}`.
     *
     * Writes the real type back into whichever int field `getCodecType()` reads (found by trial,
     * since no field here is named `mCodecType`) and transplants the framework's own
     * `BluetoothCodecType` — the codec identity the stack matches on — from `source`, a config
     * the stack itself handed us.
     */
    private fun restoreCodecType(
        cfg: BluetoothCodecConfig,
        type: Int,
        source: BluetoothCodecConfig?,
    ) {
        // Transplant the framework's BluetoothCodecType first: on newer builds the legacy int is
        // SOURCE_CODEC_TYPE_INVALID and this is the only usable user-visible identity.
        val extended = CodecCatalog.extendedCodecType(source)
        if (extended != null && CodecCatalog.extendedCodecType(cfg) == null) {
            try {
                extendedCodecTypeField?.set(cfg, extended)
            } catch (t: Throwable) {
                Log.w(TAG, "Could not copy BluetoothCodecType from source", t)
            }
        }

        // No legacy int to restore — the config already carries the extended type.
        if (type == CodecCatalog.INVALID_TYPE) {
            Log.i(TAG, "restoreCodecType: legacy type is INVALID, relying on extended codec type")
            return
        }
        if (cfg.codecType == type) return // public codec types (SBC…OPUS) survive construction

        // Find the int field `getCodecType()` reads by trial: write `type`, check, revert on miss.
        // (No field on this build is named `mCodecType`, so name lookup is useless here.)
        var fixedField: String? = null
        for (f in intFields) {
            val before = try { f.getInt(cfg) } catch (t: Throwable) { continue }
            if (before == type) { fixedField = f.name; break } // already right — nothing to write
            try {
                f.setInt(cfg, type)
            } catch (t: Throwable) {
                continue // final/immutable — try the next candidate
            }
            if (cfg.codecType == type) { fixedField = f.name; break }
            try { f.setInt(cfg, before) } catch (t: Throwable) { /* best-effort revert */ }
        }

        if (fixedField == null) {
            Log.w(
                TAG,
                "restoreCodecType FAILED for type=$type; int fields=" +
                    intFields.joinToString { "${it.name}=${try { it.getInt(cfg) } catch (t: Throwable) { "?" }}" },
            )
        } else {
            Log.i(TAG, "restoreCodecType $type via field=$fixedField extended=${extended != null}")
        }
    }

    /** Quality-only update (LDAC/LHDC `codecSpecific1`) on an existing config. */
    fun copyWithCodecSpecific1(cfg: BluetoothCodecConfig, codecSpecific1: Long): BluetoothCodecConfig? =
        buildConfig(
            CodecCatalog.typeOf(cfg), cfg.codecPriority, cfg.sampleRate, cfg.bitsPerSample, cfg.channelMode,
            codecSpecific1, cfg.codecSpecific2, cfg.codecSpecific3, cfg.codecSpecific4,
            source = cfg,
        )
}
