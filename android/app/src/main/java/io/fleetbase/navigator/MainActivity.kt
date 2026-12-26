package io.fleetbase.navigator

import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.bridge.ReactMarker
import com.facebook.react.bridge.ReactMarkerConstants
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.zoontek.rnbootsplash.RNBootSplash

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "NavigatorApp"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flag [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
          DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  /** Handle application instance creation. */
  override fun onCreate(savedInstanceState: Bundle?) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) keepSystemSplash()
    else RNBootSplash.init(this, R.style.BootTheme)
    super.onCreate(savedInstanceState)
  }

  /**
   * Android 12+: deja la pantalla de arranque del sistema, con la «S» animada, hasta que la app
   * pinta su primera vista, y la quita sin fundido. RNBootSplash la taparía enseguida con un
   * diálogo quieto y cortaría la animación. No espera a que la animación acabe.
   */
  @RequiresApi(Build.VERSION_CODES.S)
  private fun keepSystemSplash() {
    setTheme(R.style.AppTheme)
    var painted = false
    val marker = object : ReactMarker.MarkerListener {
      override fun logMarker(name: ReactMarkerConstants, tag: String?, instanceKey: Int) {
        if (name == ReactMarkerConstants.CONTENT_APPEARED) painted = true
      }
    }
    ReactMarker.addListener(marker)
    val content = findViewById<View>(android.R.id.content)
    content.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (!painted) return false
        ReactMarker.removeListener(marker)
        content.viewTreeObserver.removeOnPreDrawListener(this)
        return true
      }
    })
    splashScreen.setOnExitAnimationListener { it.remove() }
  }
}
