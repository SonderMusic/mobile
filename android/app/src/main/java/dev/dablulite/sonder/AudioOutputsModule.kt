package dev.dablulite.sonder

import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Intent
import android.media.*
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.annotation.RequiresApi
import androidx.mediarouter.app.SystemOutputSwitcherDialogController
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

class AudioOutputsModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    override fun getName() = "AudioOutputs"

    private val audio = context.getSystemService(AudioManager::class.java)!!
    private val main = Handler(Looper.getMainLooper())
    private var listening = false
    private var stopRouting: (() -> Unit)? = null

    private val adapter by lazy { context.getSystemService(BluetoothManager::class.java)?.adapter }
    private val profiles = mutableMapOf<Int, BluetoothProfile>()
    private val requested = mutableSetOf<Int>()
    private val listener = object : BluetoothProfile.ServiceListener {
        override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
            if (!listening) {
                adapter?.closeProfileProxy(profile, proxy)
                return
            }
            profiles[profile] = proxy
            changed()
        }

        override fun onServiceDisconnected(profile: Int) {
            profiles.remove(profile)
            requested.remove(profile)
            changed()
        }
    }

    // AudioManager can expose just the active headset. Profile proxies also
    // include connected media devices that aren't carrying audio yet.
    private fun ensureProfiles() {
        if (!listening || !context.hasBluetoothConnectPermission()) return
        val ids = mutableListOf(BluetoothProfile.A2DP)
        if (Build.VERSION.SDK_INT >= 29) ids.add(BluetoothProfile.HEARING_AID)
        if (Build.VERSION.SDK_INT >= 33) ids.add(BluetoothProfile.LE_AUDIO)
        for (id in ids) {
            if (id !in requested && runCatching {
                adapter?.getProfileProxy(context, listener, id)
            }.getOrNull() == true) requested.add(id)
        }
    }

    private fun changed() {
        if (listening && context.hasActiveReactInstance()) {
            context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("SonderOutputsChanged", null)
        }
    }

    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<AudioDeviceInfo>) = changed()
        override fun onAudioDevicesRemoved(removed: Array<AudioDeviceInfo>) = changed()
    }

    // Switching between already connected devices may not change the device list.
    @RequiresApi(30)
    private fun observeRouting(): () -> Unit {
        val router = MediaRouter2.getInstance(context)
        val callback = object : MediaRouter2.ControllerCallback() {
            override fun onControllerUpdated(controller: MediaRouter2.RoutingController) = changed()
        }
        // MediaRouter2 binds to the system routing service while a route callback is registered.
        val routes = object : MediaRouter2.RouteCallback() {}
        val preference = RouteDiscoveryPreference.Builder(
            listOf(MediaRoute2Info.FEATURE_LIVE_AUDIO), false
        ).build()
        router.registerRouteCallback(context.mainExecutor, routes, preference)
        router.registerControllerCallback(context.mainExecutor, callback)
        return {
            router.unregisterControllerCallback(callback)
            router.unregisterRouteCallback(routes)
        }
    }

    @ReactMethod
    fun watch(enabled: Boolean) {
        main.post {
            if (listening == enabled) return@post
            listening = enabled
            if (enabled) {
                audio.registerAudioDeviceCallback(devices, main)
                if (Build.VERSION.SDK_INT >= 30) {
                    stopRouting = runCatching { observeRouting() }.getOrNull()
                }
            } else {
                profiles.forEach { (id, proxy) -> adapter?.closeProfileProxy(id, proxy) }
                profiles.clear()
                requested.clear()
                audio.unregisterAudioDeviceCallback(devices)
                stopRouting?.invoke()
                stopRouting = null
            }
        }
    }

    override fun invalidate() {
        watch(false)
        super.invalidate()
    }

    private fun kind(type: Int) = when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_AUX_LINE -> "wired"
        AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
        AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC,
        AudioDeviceInfo.TYPE_HDMI_EARC -> "hdmi"
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLE_SPEAKER, AudioDeviceInfo.TYPE_HEARING_AID -> "bluetooth"
        else -> null
    }

    @ReactMethod
    fun snapshot(promise: Promise) {
        main.post { readOutputs(promise) }
    }

    @Suppress("DEPRECATION")
    private fun legacySelection(outputs: Array<AudioDeviceInfo>): List<Int>? {
        val route = context.getSystemService(MediaRouter::class.java)
            ?.getSelectedRoute(MediaRouter.ROUTE_TYPE_LIVE_AUDIO) ?: return null
        val candidates = outputs.filter {
            val type = kind(it.type) ?: return@filter false
            when (route.deviceType) {
                MediaRouter.RouteInfo.DEVICE_TYPE_BLUETOOTH -> type == "bluetooth"
                MediaRouter.RouteInfo.DEVICE_TYPE_SPEAKER -> type == "speaker"
                MediaRouter.RouteInfo.DEVICE_TYPE_TV -> type == "hdmi"
                else -> false
            }
        }
        val active = candidates.singleOrNull()
            ?: candidates.singleOrNull { it.productName == route.name }
        return active?.let { listOf(it.id) }
    }

    private fun readOutputs(promise: Promise) {
        try {
            ensureProfiles()
            val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val selected = if (Build.VERSION.SDK_INT >= 33) {
                val media = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build()
                runCatching { audio.getAudioDevicesForAttributes(media).map { it.id } }
                    .getOrNull()
            } else null
            val selectedIds = selected?.takeIf { it.isNotEmpty() } ?: legacySelection(outputs)
            val result = Arguments.createArray()
            for (device in outputs) {
                val category = kind(device.type) ?: continue
                result.pushMap(Arguments.createMap().apply {
                    putInt("id", device.id)
                    putString("kind", category)
                    putString("name", device.productName.toString())
                    if (category == "bluetooth" && Build.VERSION.SDK_INT >= 28) {
                        putString("address", device.address)
                    }
                    if (!selectedIds.isNullOrEmpty()) putBoolean("selected", device.id in selectedIds)
                })
            }
            val connected = Arguments.createArray()
            if (context.hasBluetoothConnectPermission()) {
                profiles.values.flatMap { runCatching { it.connectedDevices }.getOrNull().orEmpty() }
                    .distinctBy { it.address }.forEach { device ->
                        connected.pushMap(Arguments.createMap().apply {
                            putString("address", device.address)
                            putString("name", runCatching { device.name }.getOrNull() ?: "Bluetooth audio")
                        })
                    }
            }
            promise.resolve(Arguments.createMap().apply {
                putArray("outputs", result)
                putArray("connected", connected)
            })
        } catch (e: Exception) {
            promise.reject("OUTPUTS", e)
        }
    }

    @ReactMethod
    fun select(kind: String, name: String, promise: Promise) {
        main.post {
            try {
                if (Build.VERSION.SDK_INT >= 35 && transfer(kind, name)) {
                    promise.resolve(true)
                    return@post
                }
                showSwitcher()
                promise.resolve(false)
            } catch (e: Exception) {
                promise.reject("SWITCHER", e)
            }
        }
    }

    @RequiresApi(35)
    private fun transfer(category: String, name: String): Boolean {
        val router = MediaRouter2.getInstance(context)
        val route = router.systemController.transferableRoutes.singleOrNull {
            it.isSystemRoute && kind(it.type) == category &&
                (category != "bluetooth" || it.name.toString() == name)
        } ?: return false
        router.transferTo(route)
        return true
    }

    private fun showSwitcher() {
        val shown = runCatching {
            SystemOutputSwitcherDialogController.showDialog(context)
        }.getOrDefault(false)
        if (!shown) {
            context.startActivity(Intent(Settings.ACTION_SOUND_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    @ReactMethod
    fun openSwitcher(promise: Promise) {
        main.post {
            try {
                showSwitcher()
                promise.resolve(null)
            } catch (e: Exception) {
                promise.reject("SWITCHER", e)
            }
        }
    }
}
