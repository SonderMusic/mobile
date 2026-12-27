package dev.dablulite.sonder

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.atomic.AtomicBoolean

class SystemUiModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {
    companion object {
        private const val TAG = "SystemUiModule"

        private const val EVENT_BATTERY = "onSystemBatteryLevel"
        private const val EVENT_NETWORK = "onSystemNetworkType"
        private const val EVENT_BLUETOOTH = "onSystemBluetoothState"

        // Fallback re-emit interval used when a state change cannot be captured
        // through an Android event (e.g. a broadcast never arrives).
        private const val FALLBACK_INTERVAL_MS = 5000L
    }

    override fun getName() = "SystemUiModule"

    private val handler = Handler(Looper.getMainLooper())

    // Reference counts so native listeners are only active while JS is listening.
    private var batteryListeners = 0
    private var networkListeners = 0
    private var bluetoothListeners = 0

    private var batteryReceiver: BroadcastReceiver? = null
    private var bluetoothReceiver: BroadcastReceiver? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var fallbackRunnable: Runnable? = null

    private var lastBattery: Int? = null
    private var lastNetwork: String? = null
    private var lastBluetooth: Boolean? = null
    // Active music device captured from profile connection broadcasts — some
    // OEMs return an empty list from BluetoothManager.getConnectedDevices()
    // while audio is actively streaming over A2DP / LE Audio.
    @Volatile private var trackedActiveBtDevice: BluetoothDevice? = null

    private fun emit(eventName: String, data: Any) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, data)
    }

    private fun emitBattery(level: Int) {
        lastBattery = level
        emit(EVENT_BATTERY, level)
    }

    private fun emitNetwork(type: String) {
        lastNetwork = type
        emit(EVENT_NETWORK, type)
    }

    private fun emitBluetooth(state: Boolean) {
        lastBluetooth = state
        emit(EVENT_BLUETOOTH, state)
    }

    private fun readBatteryLevel(): Int {
        val bm = reactApplicationContext.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        return bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    }

    private fun readNetworkType(): String {
        val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val activeNetwork = cm.activeNetwork ?: return "none"
        val caps = cm.getNetworkCapabilities(activeNetwork) ?: return "none"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "wifi"
            else -> "none"
        }
    }

    private fun readBluetoothState(): Boolean {
        val adapter = BluetoothAdapter.getDefaultAdapter()
        if (adapter == null || !adapter.isEnabled) return false
        // "Music over Bluetooth": A2DP plus LE Audio / Hearing Aid, since some
        // headsets only ever bring up a music profile.
        if (adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED) return true
        if (Build.VERSION.SDK_INT >= 33 &&
            adapter.getProfileConnectionState(22 /* LE_AUDIO */) == BluetoothProfile.STATE_CONNECTED
        ) return true
        if (Build.VERSION.SDK_INT >= 31 &&
            adapter.getProfileConnectionState(BluetoothProfile.HEARING_AID) == BluetoothProfile.STATE_CONNECTED
        ) return true
        return false
    }

    @ReactMethod
    fun startBatteryUpdates() {
        batteryListeners++
        if (batteryListeners == 1) {
            batteryReceiver = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    emitBattery(readBatteryLevel())
                }
            }
            runCatching {
                reactApplicationContext.registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            }
            startFallbackIfNeeded()
        }
        // Initial value for THIS subscriber — not only the first one. Later
        // subscribers used to wait for the next change and appeared dead.
        emitBattery(readBatteryLevel())
    }

    @ReactMethod
    fun stopBatteryUpdates() {
        batteryListeners = (batteryListeners - 1).coerceAtLeast(0)
        if (batteryListeners == 0) {
            batteryReceiver?.let {
                runCatching { reactApplicationContext.unregisterReceiver(it) }
            }
            batteryReceiver = null
            lastBattery = null
            stopFallbackIfNeeded()
        }
    }

    @ReactMethod
    fun startNetworkUpdates() {
        networkListeners++
        if (networkListeners == 1) {
            val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            networkCallback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) = emitNetwork(readNetworkType())
                override fun onLost(network: Network) = emitNetwork(readNetworkType())
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) =
                    emitNetwork(readNetworkType())
            }
            runCatching {
                cm.registerDefaultNetworkCallback(networkCallback!!)
            }
            startFallbackIfNeeded()
        }
        // Initial value for THIS subscriber — not only the first one.
        emitNetwork(readNetworkType())
    }

    @ReactMethod
    fun stopNetworkUpdates() {
        networkListeners = (networkListeners - 1).coerceAtLeast(0)
        if (networkListeners == 0) {
            val cm = reactApplicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            networkCallback?.let { runCatching { cm.unregisterNetworkCallback(it) } }
            networkCallback = null
            lastNetwork = null
            stopFallbackIfNeeded()
        }
    }

    @ReactMethod
    fun startBluetoothUpdates() {
        bluetoothListeners++
        if (bluetoothListeners == 1) {
            bluetoothReceiver = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    handleBtIntent(intent)
                    emitBluetooth(readBluetoothState())
                }
            }
            val filter = IntentFilter().apply {
                addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
                addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED)
                if (Build.VERSION.SDK_INT >= 33) {
                    addAction("android.bluetooth.action.LE_AUDIO_CONNECTION_STATE_CHANGED")
                }
            }
            runCatching {
                reactApplicationContext.registerReceiver(bluetoothReceiver, filter)
            }
            startFallbackIfNeeded()
        }
        // Initial value for THIS subscriber — not only the first one. Screens
        // that mounted after the first subscriber used to see an empty device
        // list until the user tapped refresh.
        emitBluetooth(readBluetoothState())
    }

    /**
     * Tracks the A2DP / LE Audio device from profile connection broadcasts.
     * Some OEMs return an empty list from BluetoothManager.getConnectedDevices()
     * while audio is actively streaming, so the broadcast is our source of truth
     * for which device is (dis)connected — getBluetoothDevices() unions it in.
     */
    private fun handleBtIntent(intent: Intent?) {
        try {
            val action = intent?.action ?: return
            val isA2dp = action == BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED
            val isLe = Build.VERSION.SDK_INT >= 33 &&
                action == "android.bluetooth.action.LE_AUDIO_CONNECTION_STATE_CHANGED"
            if (!isA2dp && !isLe) return
            val device = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE, BluetoothDevice::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE)
            } ?: return
            when (intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1)) {
                BluetoothProfile.STATE_CONNECTED -> {
                    trackedActiveBtDevice = device
                    // Remember it: if the app starts after the headset already
                    // reconnected, this broadcast never arrives, and the manager
                    // query may lie — profile state still validates the fallback.
                    runCatching {
                        reactApplicationContext.getSharedPreferences("system_ui_bt", Context.MODE_PRIVATE)
                            .edit().putString("last_active_device", device.address).apply()
                    }
                }
                BluetoothProfile.STATE_DISCONNECTED ->
                    if (trackedActiveBtDevice?.address == device.address) trackedActiveBtDevice = null
            }
        } catch (t: Throwable) {
            Log.w(TAG, "handleBtIntent failed", t)
        }
    }

    /** True when any music-capable profile (A2DP / LE Audio / Hearing Aid) is up. */
    private fun isMusicProfileConnected(adapter: BluetoothAdapter): Boolean {
        return runCatching {
            adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED
        }.getOrDefault(false) ||
            (Build.VERSION.SDK_INT >= 33 && runCatching {
                adapter.getProfileConnectionState(22 /* LE_AUDIO */) == BluetoothProfile.STATE_CONNECTED
            }.getOrDefault(false)) ||
            (Build.VERSION.SDK_INT >= 31 && runCatching {
                adapter.getProfileConnectionState(BluetoothProfile.HEARING_AID) == BluetoothProfile.STATE_CONNECTED
            }.getOrDefault(false))
    }

    @ReactMethod
    fun stopBluetoothUpdates() {
        bluetoothListeners = (bluetoothListeners - 1).coerceAtLeast(0)
        if (bluetoothListeners == 0) {
            bluetoothReceiver?.let {
                runCatching { reactApplicationContext.unregisterReceiver(it) }
            }
            bluetoothReceiver = null
            lastBluetooth = null
            stopFallbackIfNeeded()
        }
    }

    /**
     * Returns paired (bonded) Bluetooth devices so the output screen can list them.
     * -> { enabled, hasPermission, devices: [{ address, name, connected, active }] }
     * `connected` = any audio-ish profile is up; `active` = a music profile
     * (A2DP / LE Audio / Hearing Aid) is up — use that for "Playing from".
     */
    @ReactMethod
    fun getBluetoothDevices(promise: Promise) {
        val out = Arguments.createMap()
        val arr = Arguments.createArray()
        try {
            val adapter = BluetoothAdapter.getDefaultAdapter()
            if (adapter == null) {
                out.putBoolean("enabled", false)
                out.putBoolean("hasPermission", false)
                out.putArray("devices", arr)
                promise.resolve(out)
                return
            }
            val hasPermission = Build.VERSION.SDK_INT < 31 || ContextCompat.checkSelfPermission(
                reactApplicationContext, android.Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
            out.putBoolean("enabled", runCatching { adapter.isEnabled }.getOrDefault(false))
            out.putBoolean("hasPermission", hasPermission)

            if (hasPermission) {
                val connectedAny = mutableSetOf<String>()
                val connectedMusic = mutableSetOf<String>()
                try {
                    val btManager = reactApplicationContext
                        .getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                    fun addProfile(profile: Int, music: Boolean) {
                        try {
                            for (d in btManager?.getConnectedDevices(profile) ?: emptyList()) {
                                d.address?.let {
                                    connectedAny.add(it)
                                    if (music) connectedMusic.add(it)
                                }
                            }
                        } catch (_: Throwable) {}
                    }
                    addProfile(BluetoothProfile.A2DP, true)
                    addProfile(BluetoothProfile.HEARING_AID, true)
                    addProfile(BluetoothProfile.HEADSET, false)
                    if (Build.VERSION.SDK_INT >= 33) addProfile(22 /* LE_AUDIO */, true)
                } catch (t: Throwable) { Log.w(TAG, "getConnectedDevices failed", t) }

                // Union the device tracked from connection broadcasts: some OEMs
                // report A2DP connected (profile state / broadcast) while
                // getConnectedDevices() comes back empty. Clear it when no music
                // profile is up anymore, so a missed disconnect can't go stale.
                trackedActiveBtDevice?.let { tracked ->
                    if (isMusicProfileConnected(adapter)) {
                        tracked.address?.let {
                            connectedAny.add(it)
                            connectedMusic.add(it)
                        }
                    } else {
                        trackedActiveBtDevice = null
                    }
                }

                // Cold start: a music profile is up but the connect broadcast was
                // missed (headset reconnected before the app launched) and the
                // manager lists nothing — fall back to the last device we saw.
                // Guarded by profile-up so a stale address can't fake a connection.
                if (connectedMusic.isEmpty() && isMusicProfileConnected(adapter)) {
                    val fallback = runCatching {
                        reactApplicationContext.getSharedPreferences("system_ui_bt", Context.MODE_PRIVATE)
                            .getString("last_active_device", null)
                    }.getOrNull()
                    if (fallback != null) {
                        connectedAny.add(fallback)
                        connectedMusic.add(fallback)
                        Log.i(TAG, "getBluetoothDevices: using persisted last-active $fallback")
                    }
                }

                // Show every paired device (no class filter — filtering is what hid
                // real headsets on some OEMs), plus anything connected that isn't
                // paired. The audio heuristic only influences ordering.
                val byAddress = LinkedHashMap<String, BluetoothDevice>()
                try {
                    adapter.bondedDevices?.forEach { d -> d.address?.let { byAddress[it] = d } }
                } catch (t: Throwable) { Log.w(TAG, "bondedDevices failed", t) }
                for (mac in connectedAny) {
                    if (!byAddress.containsKey(mac)) {
                        try { byAddress[mac] = adapter.getRemoteDevice(mac) } catch (_: Throwable) {}
                    }
                }

                data class BtDevice(val address: String, val name: String, val connected: Boolean, val active: Boolean, val audioClass: Boolean)
                val devices = byAddress.map { (addr, d) ->
                    val connected = addr in connectedAny
                    val major = try { d.bluetoothClass?.majorDeviceClass } catch (_: Throwable) { null }
                    val name = runCatching { d.alias }.getOrNull()
                        ?: runCatching { d.name }.getOrNull()
                        ?: addr
                    BtDevice(addr, name, connected, addr in connectedMusic, major == 1024 || major == 0 || major == null)
                }.sortedWith(
                    compareByDescending<BtDevice> { it.active }
                        .thenByDescending { it.connected }
                        .thenByDescending { it.audioClass }
                        .thenBy { it.name.lowercase() }
                )

                for (d in devices) {
                    val map = Arguments.createMap()
                    map.putString("address", d.address)
                    map.putString("name", d.name)
                    map.putBoolean("connected", d.connected)
                    map.putBoolean("active", d.active)
                    arr.pushMap(map)
                }
                Log.i(TAG, "getBluetoothDevices: enabled=${out.getBoolean("enabled")} profileUp=${isMusicProfileConnected(adapter)} tracked=${trackedActiveBtDevice?.address} bonded=${byAddress.size} connected=$connectedAny music=$connectedMusic kept=${devices.size}")
            } else {
                Log.w(TAG, "getBluetoothDevices: BLUETOOTH_CONNECT not granted — returning empty list")
            }
        } catch (t: Throwable) {
            Log.w(TAG, "getBluetoothDevices failed", t)
        }
        out.putArray("devices", arr)
        promise.resolve(out)
    }

    /**
     * Best-effort A2DP connect to a paired device. The hidden BluetoothA2dp.connect()
     * is blocked on some Android versions; when that happens we fall back to opening
     * the system Bluetooth panel so the user can connect there.
     * -> { connected, openedSettings }
     */
    @ReactMethod
    fun connectBluetoothDevice(address: String, promise: Promise) {
        val settled = AtomicBoolean(false)
        val adapter = BluetoothAdapter.getDefaultAdapter()
        if (adapter == null) { promise.reject("NO_ADAPTER", "No Bluetooth adapter"); return }
        val device = try { adapter.getRemoteDevice(address) } catch (_: Throwable) {
            promise.reject("BAD_ADDRESS", "Invalid Bluetooth address"); return
        }

        fun resolve(connected: Boolean, openedSettings: Boolean) {
            if (!settled.compareAndSet(false, true)) return
            val map = Arguments.createMap()
            map.putBoolean("connected", connected)
            map.putBoolean("openedSettings", openedSettings)
            promise.resolve(map)
        }

        fun openSettings() {
            try {
                reactApplicationContext.startActivity(
                    Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                resolve(false, true)
            } catch (t: Throwable) {
                Log.w(TAG, "open Bluetooth settings failed", t)
                resolve(false, false)
            }
        }

        if (Build.VERSION.SDK_INT >= 31 && ContextCompat.checkSelfPermission(
                reactApplicationContext, android.Manifest.permission.BLUETOOTH_CONNECT
            ) != PackageManager.PERMISSION_GRANTED) {
            promise.reject("NO_PERM", "BLUETOOTH_CONNECT permission not granted")
            return
        }

        if (!runCatching { adapter.isEnabled }.getOrDefault(false)) {
            openSettings() // user can enable Bluetooth from the system panel
            return
        }

        val listener = object : BluetoothProfile.ServiceListener {
            override fun onServiceConnected(profile: Int, proxy: BluetoothProfile) {
                if (settled.get()) {
                    runCatching { adapter.closeProfileProxy(BluetoothProfile.A2DP, proxy) }
                    return
                }
                val connected = try {
                    val connect = BluetoothA2dp::class.java
                        .getMethod("connect", BluetoothDevice::class.java)
                    connect.invoke(proxy, device) as? Boolean ?: false
                } catch (t: Throwable) {
                    Log.w(TAG, "A2DP connect() blocked or failed", t)
                    false
                }
                runCatching { adapter.closeProfileProxy(BluetoothProfile.A2DP, proxy) }
                if (connected) resolve(true, false) else openSettings()
            }

            override fun onServiceDisconnected(profile: Int) {
                resolve(false, false)
            }
        }

        try {
            adapter.getProfileProxy(reactApplicationContext, listener, BluetoothProfile.A2DP)
            // If the profile proxy never binds (BT wedged, service crashed), don't
            // leave the promise hanging — send the user to the system panel.
            handler.postDelayed({ if (!settled.get()) openSettings() }, 3000L)
        } catch (t: Throwable) {
            Log.w(TAG, "getProfileProxy failed", t)
            openSettings()
        }
    }

    private fun startFallbackIfNeeded() {
        if (fallbackRunnable == null && (batteryListeners > 0 || networkListeners > 0 || bluetoothListeners > 0)) {
            fallbackRunnable = Runnable {
                runFallbackTick()
                fallbackRunnable?.let { handler.postDelayed(it, FALLBACK_INTERVAL_MS) }
            }
            handler.postDelayed(fallbackRunnable!!, FALLBACK_INTERVAL_MS)
        }
    }

    private fun stopFallbackIfNeeded() {
        if (batteryListeners == 0 && networkListeners == 0 && bluetoothListeners == 0) {
            fallbackRunnable?.let { handler.removeCallbacks(it) }
            fallbackRunnable = null
        }
    }

    private fun runFallbackTick() {
        if (batteryListeners > 0) {
            val level = readBatteryLevel()
            if (level != lastBattery) emitBattery(level)
        }
        if (networkListeners > 0) {
            val type = readNetworkType()
            if (type != lastNetwork) emitNetwork(type)
        }
        if (bluetoothListeners > 0) {
            val state = readBluetoothState()
            if (state != lastBluetooth) emitBluetooth(state)
        }
    }

    override fun invalidate() {
        stopBatteryUpdates()
        stopNetworkUpdates()
        stopBluetoothUpdates()
        super.invalidate()
    }

    private fun rootCauseMessage(t: Throwable): String {
        var cause: Throwable? = t
        while (cause?.cause != null && cause.cause !== cause) {
            cause = cause.cause
        }
        return cause?.message ?: t.message ?: "Unknown error"
    }

    @ReactMethod
    fun enterCarHomeUi(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
            ?: return promise.reject("NO_ACTIVITY", "No current activity")
        activity.runOnUiThread {
            try {
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                val window = activity.window
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    window.setDecorFitsSystemWindows(false)
                    window.insetsController?.let { controller ->
                        controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                        controller.systemBarsBehavior =
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    }
                } else {
                    @Suppress("DEPRECATION")
                    window.setFlags(
                        WindowManager.LayoutParams.FLAG_FULLSCREEN,
                        WindowManager.LayoutParams.FLAG_FULLSCREEN
                    )
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility =
                        (android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                or android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                or android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                or android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                or android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                                or android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
                }
                promise.resolve(true)
            } catch (t: Throwable) {
                promise.reject("CAR_HOME_ENTER_FAILED", rootCauseMessage(t))
            }
        }
    }

    @ReactMethod
    fun exitCarHomeUi(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
            ?: return promise.reject("NO_ACTIVITY", "No current activity")
        activity.runOnUiThread {
            try {
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                val window = activity.window
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    window.setDecorFitsSystemWindows(true)
                    window.insetsController?.show(
                        WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars()
                    )
                } else {
                    @Suppress("DEPRECATION")
                    window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
                    @Suppress("DEPRECATION")
                    window.decorView.systemUiVisibility = android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                }
                promise.resolve(true)
            } catch (t: Throwable) {
                promise.reject("CAR_HOME_EXIT_FAILED", rootCauseMessage(t))
            }
        }
    }
}
