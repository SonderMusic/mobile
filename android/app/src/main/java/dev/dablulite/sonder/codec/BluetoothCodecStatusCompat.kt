package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothCodecConfig
import android.bluetooth.BluetoothCodecStatus
import android.util.Log
import java.lang.reflect.Method

/**
 * `BluetoothCodecStatus` accessors — all hidden API, resolved **by name** so an OEM that
 * renames or removes one is detectable (logged + null) instead of crashing.
 *
 * See: bit-depth-sample-rate-switching.md §2.2.
 */
object BluetoothCodecStatusCompat {
    private const val TAG = CodecUtil.TAG

    private fun resolve(name: String): Method? = try {
        BluetoothCodecStatus::class.java.getMethod(name)
    } catch (e: NoSuchMethodException) {
        Log.w(TAG, "Method $name not found on this device")
        null
    }

    private val codecConfigMethod: Method? by lazy { resolve("getCodecConfig") }
    private val localCapsMethod: Method? by lazy { resolve("getCodecsLocalCapabilities") }
    private val selectableCapsMethod: Method? by lazy { resolve("getCodecsSelectableCapabilities") }

    val isSupported: Boolean
        get() = codecConfigMethod != null

    /** The config that is active right now. */
    fun getCodecConfig(status: BluetoothCodecStatus?): BluetoothCodecConfig? =
        invoke(codecConfigMethod, status, "getCodecConfig") as? BluetoothCodecConfig

    /** What the *phone/stack* can do (diagnostics screen only). */
    fun getLocalCapabilities(status: BluetoothCodecStatus?): List<BluetoothCodecConfig> =
        readCapabilities(status, localCapsMethod, "getCodecsLocalCapabilities")

    /** What can be selected *right now for this device* — **this is what the UI must use**. */
    fun getSelectableCapabilities(status: BluetoothCodecStatus?): List<BluetoothCodecConfig> =
        readCapabilities(status, selectableCapsMethod, "getCodecsSelectableCapabilities")

    private fun invoke(m: Method?, status: BluetoothCodecStatus?, tag: String): Any? {
        if (status == null || m == null) return null
        return try {
            m.invoke(status)
        } catch (t: Throwable) {
            Log.w(TAG, "Reflective access to $tag failed", t)
            null
        }
    }

    private fun readCapabilities(
        status: BluetoothCodecStatus?,
        m: Method?,
        tag: String,
    ): List<BluetoothCodecConfig> {
        if (status == null || m == null) return emptyList()
        return try {
            when (val r = m.invoke(status)) {
                is List<*> -> r.filterIsInstance<BluetoothCodecConfig>()
                is Array<*> -> r.filterIsInstance<BluetoothCodecConfig>()
                else -> emptyList()
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Reflective access to $tag failed", t)
            emptyList()
        }
    }
}
