package dev.dablulite.sonder.codec

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothCodecConfig
import android.bluetooth.BluetoothCodecStatus
import android.bluetooth.BluetoothDevice
import android.util.Log
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/**
 * Cached handles for the two hidden `BluetoothA2dp` methods this app needs:
 *  - `getCodecStatus(BluetoothDevice)` — read the active codec config + capability lists
 *  - `setCodecConfigPreference(BluetoothDevice, BluetoothCodecConfig)` — push a new config
 *
 * Handles are resolved **once** (lazy). A null handle means the OEM removed/renamed the API:
 * callers surface that as UNSUPPORTED, never as a crash.
 *
 * See: bit-depth-sample-rate-switching.md §2.1.
 */
object A2dpCodecMethods {
    private const val TAG = CodecUtil.TAG

    val getCodecStatus: Method? by lazy {
        try {
            BluetoothA2dp::class.java.getMethod("getCodecStatus", BluetoothDevice::class.java)
        } catch (t: Throwable) {
            Log.w(TAG, "Method getCodecStatus not found on this device")
            null
        }
    }

    val setCodecConfigPreference: Method? by lazy {
        try {
            BluetoothA2dp::class.java.getMethod(
                "setCodecConfigPreference",
                BluetoothDevice::class.java,
                BluetoothCodecConfig::class.java,
            )
        } catch (t: Throwable) {
            Log.w(TAG, "Method setCodecConfigPreference not found on this device")
            null
        }
    }

    val isSupported: Boolean
        get() = getCodecStatus != null &&
            setCodecConfigPreference != null &&
            BluetoothCodecConfigCompat.isSupported &&
            BluetoothCodecStatusCompat.isSupported

    /**
     * @throws NoSuchMethodException when the hidden API is unavailable.
     * @throws Throwable when the framework call itself failed (already unwrapped from
     *         `InvocationTargetException` so the root cause reaches the error state).
     */
    fun getCodecStatus(a2dp: BluetoothA2dp, device: BluetoothDevice): BluetoothCodecStatus? {
        val m = getCodecStatus ?: throw NoSuchMethodException("BluetoothA2dp.getCodecStatus(BluetoothDevice)")
        try {
            return m.invoke(a2dp, device) as? BluetoothCodecStatus
        } catch (e: InvocationTargetException) {
            throw (e.targetException ?: e)
        }
    }

    /**
     * @throws NoSuchMethodException when the hidden API is unavailable.
     * @throws Throwable when the framework call itself failed (already unwrapped).
     */
    fun setCodecConfigPreference(
        a2dp: BluetoothA2dp,
        device: BluetoothDevice,
        cfg: BluetoothCodecConfig,
    ) {
        val m = setCodecConfigPreference
            ?: throw NoSuchMethodException("BluetoothA2dp.setCodecConfigPreference(BluetoothDevice, BluetoothCodecConfig)")
        try {
            m.invoke(a2dp, device, cfg)
        } catch (e: InvocationTargetException) {
            throw (e.targetException ?: e)
        }
    }
}
