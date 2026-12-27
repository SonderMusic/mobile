package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothCodecConfig

/**
 * Bit-mask constants and pure decode helpers for `android.bluetooth.BluetoothCodecConfig`.
 *
 * `getSampleRate()` / `getBitsPerSample()` / `getChannelMode()` return **bit masks**, not raw
 * Hz / bit depths — e.g. 0x2 means 48 kHz. Every mapping here is a pure function (no framework
 * calls, no reflection) so it is safe to call from any thread.
 *
 * See: bit-depth-sample-rate-switching.md §3.
 */
object CodecUtil {
    const val TAG = "BT/Codec"

    /**
     * AOSP's deprecated `SOURCE_CODEC_TYPE_*` constants. Vendor codecs (LHDC V5, L2HC, …) have
     * no constant here — their int is assigned by the stack and must be read at runtime via
     * [CodecCatalog]. In particular `LC3 = 5` is **not** LHDC, and `7`/`8` are not LHDC either.
     */
    object CodecType {
        const val SBC = 0
        const val AAC = 1
        const val APTX = 2
        const val APTX_HD = 3
        const val LDAC = 4
        const val LC3 = 5
        const val OPUS = 6
        const val INVALID = 1_000_000
    }

    /** Flag → Hz, ascending (1 → 44100 … 32 → 192000). */
    val SAMPLE_RATE_HZ = listOf(
        0x01 to 44100,
        0x02 to 48000,
        0x04 to 88200,
        0x08 to 96000,
        0x10 to 176400,
        0x20 to 192000,
    )

    val SAMPLE_RATE_BITS = intArrayOf(0x01, 0x02, 0x04, 0x08, 0x10, 0x20)
    val BITS_PER_SAMPLE_BITS = intArrayOf(0x01, 0x02, 0x04, 0x08)
    val CHANNEL_MODE_BITS = intArrayOf(0x01, 0x02, 0x04)

    const val SAMPLE_RATE_DEFAULT = 0
    const val BITS_PER_SAMPLE_DEFAULT = 0
    const val CHANNEL_MODE_DEFAULT = 0
    const val CHANNEL_MODE_MONO = 0x01
    const val CHANNEL_MODE_STEREO = 0x02

    // ── Mask → option lists (pure bit tests, no framework calls) ──────────────

    fun supportedSampleRates(mask: Int): List<Int> = buildList {
        for (bit in SAMPLE_RATE_BITS) if (mask and bit != 0) add(bit)
    }

    fun supportedBitsPerSample(mask: Int): List<Int> = buildList {
        for (bit in BITS_PER_SAMPLE_BITS) if (mask and bit != 0) add(bit)
    }

    fun supportedChannelModes(mask: Int): List<Int> = buildList {
        for (bit in CHANNEL_MODE_BITS) if (mask and bit != 0) add(bit)
    }

    // ── Mask → real values ────────────────────────────────────────────────────

    /** 0x2 → 48000. Combined masks pick the highest set rate; raw-Hz OEM values pass through. */
    fun sampleRateToHz(mask: Int): Int = when {
        mask <= 0 -> 0
        mask >= 1000 -> mask // OEM returned raw Hz instead of a flag
        else -> SAMPLE_RATE_HZ.asReversed().firstOrNull { mask and it.first != 0 }?.second ?: 0
    }

    /** 0x2 → 24. Same raw-value and combined-mask tolerance as above. */
    fun bitsPerSampleToDepth(mask: Int): Int = when {
        mask <= 0 -> 0
        mask >= 16 -> mask // raw bit depth instead of a flag
        mask and 0x04 != 0 -> 32
        mask and 0x08 != 0 -> 32 // vendor-specific "24/32" — report the wider container
        mask and 0x02 != 0 -> 24
        mask and 0x01 != 0 -> 16
        else -> 0
    }

    /**
     * 48000 → 0x2. Unknown rates fall back to the *nearest* standard rate (the previous
     * behaviour bucketed odd server values); returns 0 only when nothing is comparable.
     */
    fun hzToSampleRateFlag(hz: Int): Int {
        if (hz <= 0) return 0
        SAMPLE_RATE_HZ.firstOrNull { it.second == hz }?.let { return it.first }
        return SAMPLE_RATE_HZ.minByOrNull { kotlin.math.abs(it.second - hz) }?.first ?: 0
    }

    /** 24 → 0x2. Returns 0 for unknown depths. */
    fun depthToBitsFlag(depth: Int): Int = when (depth) {
        16 -> 0x01
        24 -> 0x02
        32 -> 0x04
        else -> 0
    }

    // ── Names (logging + UI labels) ───────────────────────────────────────────

    fun sampleRateName(flag: Int): String = when (flag) {
        0 -> "DEFAULT"
        0x01 -> "44100"
        0x02 -> "48000"
        0x04 -> "88200"
        0x08 -> "96000"
        0x10 -> "176400"
        0x20 -> "192000"
        else -> "UNKNOWN($flag)"
    }

    fun bitsName(flag: Int): String = when (flag) {
        0 -> "DEFAULT"
        0x01 -> "16"
        0x02 -> "24"
        0x04 -> "32"
        0x08 -> "24/32"
        else -> "UNKNOWN($flag)"
    }

    fun channelName(flag: Int): String = when (flag) {
        0 -> "DEFAULT"
        0x01 -> "MONO"
        0x02 -> "STEREO"
        else -> "UNKNOWN($flag)"
    }

    fun codecTypeName(type: Int): String = when (type) {
        CodecType.SBC -> "SBC"
        CodecType.AAC -> "AAC"
        CodecType.APTX -> "aptX"
        CodecType.APTX_HD -> "aptX HD"
        CodecType.LDAC -> "LDAC"
        CodecType.LC3 -> "LC3"
        CodecType.OPUS -> "Opus"
        CodecType.INVALID -> "INVALID"
        else -> "VENDOR($type)"
    }

    /** Runtime display name (`LHDC V5`, `L2HC V3`, …) from the stack's own codec name. */
    fun codecTypeName(cfg: BluetoothCodecConfig): String = CodecCatalog.identityOf(cfg).name

    /** Stable one-line description used in every `BT/Codec` log line. */
    fun describe(cfg: BluetoothCodecConfig?): String {
        if (cfg == null) return "null"
        val identity = CodecCatalog.identityOf(cfg)
        val id = identity.codecId?.let { " id=${CodecCatalog.formatId(it)}" }.orEmpty()
        return "type=${identity.name}(${identity.type})$id sr=${cfg.sampleRate} " +
            "bps=${cfg.bitsPerSample} ch=${cfg.channelMode} cs1=${cfg.codecSpecific1}"
    }

    /** HD codecs renegotiate slowly — they get the longer follow-up delay (§5.4). */
    fun isHdCodec(type: Int): Boolean =
        type == CodecType.APTX_HD || type == CodecType.LDAC || type == CodecType.LC3

    /** Name-aware HD check — required for vendor codecs whose int is device-specific. */
    fun isHdCodec(cfg: BluetoothCodecConfig?): Boolean = CodecCatalog.isHdCodec(cfg)
}
