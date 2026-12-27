package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothCodecConfig

/**
 * Builds the target `BluetoothCodecConfig` for a switch, plus the three "extra step"
 * helpers (primer config, two-step first config, sample-rate hop codec).
 *
 * See: bit-depth-sample-rate-switching.md §5.2–§5.3.
 */
object CodecConfigFactory {
    /** Reference app pushes configs with `CODEC_PRIORITY_HIGHEST`. */
    const val CODEC_PRIORITY_HIGHEST = 1_000_000

    /** First axis value that differs from the target wins: 48k, 44.1k, 96k, 88.2k, 192k, 176.4k. */
    val SAMPLE_RATE_CANDIDATES = intArrayOf(0x02, 0x01, 0x08, 0x04, 0x20, 0x10)
    val BITS_PER_SAMPLE_CANDIDATES = intArrayOf(0x01, 0x02, 0x04)
    val CHANNEL_MODE_CANDIDATES = intArrayOf(0x02, 0x01)

    /** Ordered preference for the sample-rate hop fallback codec. */
    val SAMPLE_RATE_HOP_FALLBACK_CODECS = intArrayOf(
        CodecUtil.CodecType.SBC,
        CodecUtil.CodecType.AAC,
        CodecUtil.CodecType.APTX,
        CodecUtil.CodecType.APTX_HD,
        CodecUtil.CodecType.LDAC,
    )

    /**
     * `0` on any axis means "leave it unspecified". With `inheritWhenZero` the value is
     * pulled from `alt` (the selectable-capability entry for this codec, falling back to
     * the currently active config) so the stack never has to guess.
     */
    fun generate(
        type: Int,
        priority: Int,
        sampleRate: Int,
        bitsPerSample: Int,
        channelMode: Int,
        codecSpecific1: Long,
        alt: BluetoothCodecConfig?,
        inheritWhenZero: Boolean,
        source: BluetoothCodecConfig? = null,
    ): BluetoothCodecConfig? {
        if (!inheritWhenZero || alt == null) {
            return BluetoothCodecConfigCompat.buildConfig(
                type, priority, sampleRate, bitsPerSample, channelMode, codecSpecific1,
                source = source,
            )
        }
        return BluetoothCodecConfigCompat.buildConfig(
            type,
            priority,
            if (sampleRate != 0) sampleRate else alt.sampleRate,
            if (bitsPerSample != 0) bitsPerSample else alt.bitsPerSample,
            if (channelMode != 0) channelMode else alt.channelMode,
            if (codecSpecific1 != 0L) codecSpecific1 else alt.codecSpecific1,
            source = source,
        )
    }

    /**
     * Force-playback primer: the first axis the device supports **and** whose value differs
     * from the target, so the headset notices a real change before the real target arrives.
     *
     * @return a same-codec config to push first, or `null` when no axis is free.
     */
    fun pickPrimer(
        entry: BluetoothCodecConfig?,
        target: BluetoothCodecConfig,
        priority: Int,
    ): BluetoothCodecConfig? {
        if (entry == null) return null
        val sr = SAMPLE_RATE_CANDIDATES.firstOrNull {
            entry.sampleRate and it != 0 && it != target.sampleRate
        }
        if (sr != null) return build(sr, target.bitsPerSample, target.channelMode, entry, target, priority)
        val bps = BITS_PER_SAMPLE_CANDIDATES.firstOrNull {
            entry.bitsPerSample and it != 0 && it != target.bitsPerSample
        }
        if (bps != null) return build(target.sampleRate, bps, target.channelMode, entry, target, priority)
        val ch = CHANNEL_MODE_CANDIDATES.firstOrNull {
            entry.channelMode and it != 0 && it != target.channelMode
        }
        if (ch != null) return build(target.sampleRate, target.bitsPerSample, ch, entry, target, priority)
        return null
    }

    private fun build(
        sampleRate: Int,
        bitsPerSample: Int,
        channelMode: Int,
        entry: BluetoothCodecConfig,
        target: BluetoothCodecConfig,
        priority: Int,
    ): BluetoothCodecConfig? = BluetoothCodecConfigCompat.buildConfig(
        CodecCatalog.typeOf(target),
        priority,
        sampleRate,
        bitsPerSample,
        channelMode,
        target.codecSpecific1,
        if (target.codecSpecific2 != 0L) target.codecSpecific2 else entry.codecSpecific2,
        target.codecSpecific3,
        target.codecSpecific4,
        source = entry, // same codec type → carries the framework's BluetoothCodecType
    )

    /**
     * Sample-rate hop: switch to a *different* codec first — that forces a full renegotiation,
     * which is the only way some stacks accept a rate change.
     *
     * @return the fallback codec type, `0` when SBC itself is the only option, or `null` for
     *         "no hop possible".
     */
    fun pickSampleRateHopCodec(
        selectable: List<BluetoothCodecConfig>,
        requestedType: Int,
    ): Int? {
        val present = selectable.map { it.codecType }.toSet()
        val hop = SAMPLE_RATE_HOP_FALLBACK_CODECS.firstOrNull { present.contains(it) && it != requestedType }
        return hop ?: if (requestedType != 0) 0 else null
    }
}
