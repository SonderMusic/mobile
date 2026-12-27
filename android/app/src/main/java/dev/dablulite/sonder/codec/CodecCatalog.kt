package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothCodecConfig
import java.lang.reflect.Method
import java.util.concurrent.ConcurrentHashMap

/**
 * Runtime codec identity.
 *
 * Vendor codec types (LHDC V5, LHDC LL, L2HC, …) have **no AOSP constant** and the int is
 * assigned by the vendor stack, so it differs per device. The only safe source is what the
 * stack itself reports for the connected device:
 *  - `BluetoothCodecConfig.toString()` → `codecName:` / `mCodecType:`
 *  - `getExtendedCodecType()` → `getCodecId()` / `getCodecName()` on newer builds
 *  - public `getCodecType()` as a final fallback
 *
 * The reference app (com.amrg.bluetooth_codec_converter) does the same string scrape and then
 * echoes the returned int back into `BluetoothCodecConfig`; it never hardcodes LHDC V5 = 7.
 * See `lhdcv5-codec-type-priority.md` §3–§5.
 */
data class CodecIdentity(
    /** Runtime `mCodecType` value — use this when building a config for this codec. */
    val type: Int,
    /** Normalized display name, e.g. `LHDC V5`, `LDAC`, `aptX Adaptive`. */
    val name: String,
    /** The name exactly as the stack printed it, when available. */
    val rawName: String?,
    /** `BluetoothCodecType.getCodecId()` on builds that expose the extended type. */
    val codecId: Long?,
    /** True for vendor codecs (no AOSP `SOURCE_CODEC_TYPE_*` constant). */
    val vendor: Boolean,
) {
    /** Stable identity for matching a capability entry to the active config. */
    val key: String
        get() = codecId?.let { "id:$it" } ?: "type:$type"
}

data class CodecEntry(
    val config: BluetoothCodecConfig,
    val identity: CodecIdentity,
)

object CodecCatalog {
    /** Same value as `BluetoothCodecConfig.SOURCE_CODEC_TYPE_INVALID`. */
    const val INVALID_TYPE = 1_000_000

    // AOSP's deprecated public source types. LC3 is 5 and Opus is 6 — 5 is NOT LHDC.
    private const val TYPE_SBC = 0
    private const val TYPE_AAC = 1
    private const val TYPE_APTX = 2
    private const val TYPE_APTX_HD = 3
    private const val TYPE_LDAC = 4
    private const val TYPE_LC3 = 5
    private const val TYPE_OPUS = 6

    private val codecNameRegex = Regex("codecName\\s*[:=]\\s*([^,}]*)")
    private val codecTypeRegex = Regex("mCodecType\\s*[:=]\\s*(-?\\d+)")

    private val lhdcVersionRegex = Regex("(?i)lhdc[\\s_-]*v?(\\d+)")
    private val lhdcLlRegex = Regex("(?i)lhdc[\\s_-]*ll")
    private val l2hcVersionRegex = Regex("(?i)l2hc[\\s_-]*v?(\\d+)")
    private val lc3PlusRegex = Regex("(?i)lc3[\\s_-]*(?:plus|\\+)")
    private val lc3LlRegex = Regex("(?i)lc3[\\s_-]*ll")
    private val aptxAdaptiveRegex = Regex("(?i)aptx[\\s_-]*adaptive(?:[\\s_-]*v?(\\d+))?")
    private val samsungScalableRegex = Regex("(?i)samsung[\\s_-]*scalable")
    private val samsungSeamlessRegex = Regex("(?i)samsung[\\s_-]*seamless")
    private val whitespaceRegex = Regex("\\s+")

    private val placeholderNames = setOf("null", "none", "n/a", "unknown", "default")

    /** Extended `BluetoothCodecType` accessors — absent below Android 16, hence reflection. */
    private val extendedCodecTypeGetter: Method? by lazy {
        try {
            BluetoothCodecConfig::class.java.getMethod("getExtendedCodecType")
        } catch (t: Throwable) {
            null
        }
    }

    private val codecIdGetter: Method? by lazy { methodOrNull("android.bluetooth.BluetoothCodecType", "getCodecId") }
    private val extendedNameGetter: Method? by lazy { methodOrNull("android.bluetooth.BluetoothCodecType", "getCodecName") }
    private val nativeTypeGetter: Method? by lazy { methodOrNull("android.bluetooth.BluetoothCodecType", "getNativeCodecType") }

    /** Raw-string → normalized-name cache (regex normalization runs for every log line otherwise). */
    private val normalizedNames = ConcurrentHashMap<String, String>()

    private fun methodOrNull(className: String, method: String): Method? = try {
        Class.forName(className).getMethod(method)
    } catch (t: Throwable) {
        null
    }

    // ── Config → identity ────────────────────────────────────────────────────

    fun identityOf(config: BluetoothCodecConfig): CodecIdentity {
        val text = try {
            config.toString()
        } catch (t: Throwable) {
            null
        }

        val parsedName = text?.let { codecNameRegex.find(it)?.groupValues?.getOrNull(1) }
        val parsedType = text?.let { codecTypeRegex.find(it)?.groupValues?.getOrNull(1)?.toIntOrNull() }
        val publicType = try {
            config.codecType
        } catch (t: Throwable) {
            INVALID_TYPE
        }
        val extended = extendedCodecType(config)
        val extendedName = extended?.let { invokeString(extendedNameGetter, it) }
        val nativeType = extended?.let { invokeInt(nativeTypeGetter, it) }
        val codecId = extended?.let { invokeLong(codecIdGetter, it) }

        // The reference app applies the int printed by the stack, so prefer the toString value;
        // fall back to the public getter / extended native type when an OEM leaves it out.
        val type = listOf(parsedType, publicType, nativeType)
            .firstOrNull { it != null && it >= 0 && it != INVALID_TYPE }
            ?: publicType

        val rawName = listOf(parsedName, extendedName)
            .firstOrNull { !isPlaceholder(it) }
            ?: parsedName
            ?: extendedName

        val name = normalizeName(parsedName)
            ?: normalizeName(extendedName)
            ?: publicName(type)

        val vendor = type !in TYPE_SBC..TYPE_OPUS || isVendorCodecId(codecId)

        return CodecIdentity(type = type, name = name, rawName = rawName, codecId = codecId, vendor = vendor)
    }

    /** The runtime int to put into `BluetoothCodecConfig` / compare against capabilities. */
    fun typeOf(config: BluetoothCodecConfig?): Int = config?.let { identityOf(it).type } ?: -1

    fun nameOf(config: BluetoothCodecConfig?): String = config?.let { identityOf(it).name } ?: "null"

    /** Vendor codec id when the build exposes `BluetoothCodecType`. */
    fun codecIdOf(config: BluetoothCodecConfig?): Long? = config?.let { identityOf(it).codecId }

    fun extendedCodecType(config: BluetoothCodecConfig?): Any? {
        if (config == null) return null
        return try {
            extendedCodecTypeGetter?.invoke(config)
        } catch (t: Throwable) {
            null
        }
    }

    // ── Capability lookup ────────────────────────────────────────────────────

    /**
     * Capability entries paired with their runtime identity, deduped by codec id (newer builds)
     * or `mCodecType`. Malformed/unknown entries are kept — the stack may still accept them.
     */
    fun entries(capabilities: List<BluetoothCodecConfig>): List<CodecEntry> =
        capabilities.map { CodecEntry(it, identityOf(it)) }.distinctBy { it.identity.key }

    /** Find a codec by display name (`LHDC V5`, `lhdcv5`, `LDAC`, …). */
    fun findEntry(capabilities: List<BluetoothCodecConfig>, name: String): CodecEntry? {
        val wanted = nameKey(name)
        if (wanted.isEmpty()) return null
        return entries(capabilities).firstOrNull { nameKey(it.identity.name) == wanted }
    }

    /** Runtime codec type for a display name, or `null` when the device did not advertise it. */
    fun typeFor(capabilities: List<BluetoothCodecConfig>, name: String): Int? =
        findEntry(capabilities, name)?.identity?.type

    /** Find the capability entry belonging to the active config (id first, then type/name). */
    fun findEntryFor(
        capabilities: List<BluetoothCodecConfig>,
        active: BluetoothCodecConfig,
    ): CodecEntry? {
        val target = identityOf(active)
        val all = entries(capabilities)
        return all.firstOrNull { sameCodec(it.identity, target) }
            ?: all.firstOrNull { nameKey(it.identity.name) == nameKey(target.name) }
            ?: all.firstOrNull { it.identity.type == target.type }
    }

    fun findEntryFor(
        capabilities: List<BluetoothCodecConfig>,
        identity: CodecIdentity,
    ): CodecEntry? {
        val all = entries(capabilities)
        return all.firstOrNull { sameCodec(it.identity, identity) }
            ?: all.firstOrNull { nameKey(it.identity.name) == nameKey(identity.name) }
            ?: all.firstOrNull { it.identity.type == identity.type }
    }

    fun sameCodec(a: CodecIdentity, b: CodecIdentity): Boolean {
        if (a.codecId != null && b.codecId != null && a.codecId != b.codecId) return false
        if (a.type == b.type) return true
        return nameKey(a.name) == nameKey(b.name)
    }

    // ── Name rules (mirrors the reference app's classifier) ──────────────────

    /** Park the family / version a vendor string describes, or `null` for "no useful name". */
    fun normalizeName(raw: String?): String? {
        val value = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        if (isPlaceholder(value)) return null

        normalizedNames[value]?.let { return it }
        val normalized = normalizeUncached(value)
        normalizedNames[value] = normalized
        return normalized
    }

    private fun normalizeUncached(value: String): String {
        val clean = value
            .replace('_', ' ')
            .replace('-', ' ')
            .replace(whitespaceRegex, " ")
            .trim()

        lhdcLlRegex.find(clean)?.let { return "LHDC LL" }
        lhdcVersionRegex.find(clean)?.let { match ->
            val version = match.groupValues.getOrNull(1).orEmpty()
            return if (version.isEmpty()) "LHDC" else "LHDC V$version"
        }
        if (clean.equals("LHDC", ignoreCase = true)) return "LHDC"

        l2hcVersionRegex.find(clean)?.let { match ->
            val version = match.groupValues.getOrNull(1).orEmpty()
            return if (version.isEmpty()) "L2HC" else "L2HC V$version"
        }
        if (clean.equals("L2HC", ignoreCase = true)) return "L2HC"

        lc3PlusRegex.find(clean)?.let { return "LC3+" }
        lc3LlRegex.find(clean)?.let { return "LC3 LL" }

        aptxAdaptiveRegex.find(clean)?.let { match ->
            val version = match.groupValues.getOrNull(1).orEmpty()
            return if (version.isEmpty()) "aptX Adaptive" else "aptX Adaptive V$version"
        }
        if (clean.contains("aptx", ignoreCase = true)) {
            when {
                clean.contains("lossless", ignoreCase = true) -> return "aptX Lossless"
                clean.contains("hd", ignoreCase = true) -> return "aptX HD"
                clean.contains("tws+", ignoreCase = true) -> return "aptX TWS+"
                clean.contains("tws", ignoreCase = true) -> return "aptX TWS"
                clean.contains("voice", ignoreCase = true) -> return "aptX Voice"
                clean.equals("aptx", ignoreCase = true) -> return "aptX"
            }
        }

        samsungScalableRegex.find(clean)?.let { return "Samsung Scalable" }
        samsungSeamlessRegex.find(clean)?.let { return "Samsung Seamless" }

        return when (clean.lowercase()) {
            "sbc" -> "SBC"
            "aac" -> "AAC"
            "ldac" -> "LDAC"
            "opus" -> "Opus"
            "flac" -> "FLAC"
            "llac" -> "LLAC"
            "lc3" -> "LC3"
            "l2hc" -> "L2HC"
            "lhdc" -> "LHDC"
            "aptx" -> "aptX"
            "aptx hd" -> "aptX HD"
            "aptx adaptive" -> "aptX Adaptive"
            else -> clean
        }
    }

    /** `LHDC V5` / `LHDC5` / `lhdc-v5` → the same lookup key. */
    fun nameKey(name: String?): String = (normalizeName(name) ?: name.orEmpty())
        .lowercase()
        .replace(Regex("[\\s_-]+"), "")
        .replace(Regex("v(?=\\d)"), "")

    fun isLhdcV5(identity: CodecIdentity): Boolean {
        if (identity.codecId?.let { isLhdcV5CodecId(it) } == true) return true
        return lhdcVersionRegex.find(identity.name)?.groupValues?.getOrNull(1) == "5"
    }

    fun isLhdcV5(config: BluetoothCodecConfig?): Boolean = config?.let { isLhdcV5(identityOf(it)) } == true

    /**
     * Extended codec id layout (AOSP `BluetoothCodecType`): bits 24-39 are the vendor codec id;
     * `CODEC_ID_LHDCV5` carries ASCII "L5" (`0x4C35`).
     */
    fun isLhdcV5CodecId(codecId: Long): Boolean = ((codecId ushr 24) and 0xFFFF) == 0x4C35L

    /** True only for bitstreams that need the longer follow-up re-apply (§5.4). */
    fun isHdCodec(identity: CodecIdentity): Boolean = when {
        identity.type == TYPE_APTX_HD || identity.type == TYPE_LDAC || identity.type == TYPE_LC3 -> true
        identity.name.startsWith("LHDC", ignoreCase = true) -> true
        identity.name.startsWith("L2HC", ignoreCase = true) -> true
        identity.name.equals("LLAC", ignoreCase = true) -> true
        identity.name.startsWith("LC3", ignoreCase = true) -> true
        identity.name.startsWith("aptX Adaptive", ignoreCase = true) -> true
        identity.name.startsWith("aptX HD", ignoreCase = true) -> true
        identity.name.startsWith("aptX Lossless", ignoreCase = true) -> true
        else -> false
    }

    fun isHdCodec(config: BluetoothCodecConfig?): Boolean = config?.let { isHdCodec(identityOf(it)) } == true

    // ── Helpers ──────────────────────────────────────────────────────────────

    private fun isPlaceholder(value: String?): Boolean {
        val text = value?.trim()?.lowercase() ?: return true
        if (text.isEmpty() || text in placeholderNames) return true
        return text.startsWith("unknown codec") || text.startsWith("vendor(")
    }

    private fun publicName(type: Int): String = when (type) {
        TYPE_SBC -> "SBC"
        TYPE_AAC -> "AAC"
        TYPE_APTX -> "aptX"
        TYPE_APTX_HD -> "aptX HD"
        TYPE_LDAC -> "LDAC"
        TYPE_LC3 -> "LC3"
        TYPE_OPUS -> "Opus"
        INVALID_TYPE -> "INVALID"
        else -> "VENDOR($type)"
    }

    private fun isVendorCodecId(codecId: Long?): Boolean =
        codecId != null && (codecId and 0xFFL) == 0xFFL

    private fun invokeInt(method: Method?, target: Any): Int? = try {
        method?.invoke(target) as? Int
    } catch (t: Throwable) {
        null
    }

    private fun invokeLong(method: Method?, target: Any): Long? = try {
        method?.invoke(target) as? Long
    } catch (t: Throwable) {
        null
    }

    private fun invokeString(method: Method?, target: Any): String? = try {
        method?.invoke(target) as? String
    } catch (t: Throwable) {
        null
    }

    fun formatId(codecId: Long): String = "0x" + codecId.toString(16)
}
