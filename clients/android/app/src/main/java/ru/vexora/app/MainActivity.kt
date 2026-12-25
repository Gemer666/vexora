package ru.vexora.app

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var setupView: View
    private lateinit var addressInput: EditText
    private lateinit var portInput: EditText
    private lateinit var errorText: TextView
    private var currentHost: String? = null

    private val prefs by lazy { getSharedPreferences("vexora", Context.MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = FrameLayout(this)
        webView = buildWebView()
        setupView = buildSetupView()
        root.addView(webView, match())
        root.addView(setupView, match())
        setContentView(root)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.visibility == View.VISIBLE && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        val saved = prefs.getString("url", null)
        when {
            saved == null -> showSetup(null)
            savedInstanceState != null && webView.restoreState(savedInstanceState) != null -> {
                currentHost = Uri.parse(saved).host
                setupView.visibility = View.GONE
                webView.visibility = View.VISIBLE
            }
            else -> openServer(saved)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onPause() { super.onPause(); webView.onPause() }
    override fun onResume() { super.onResume(); webView.onResume() }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menu.add(0, 1, 0, "Сменить сервер")
        menu.add(0, 2, 1, "Обновить")
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean = when (item.itemId) {
        1 -> { showSetup(null); true }
        2 -> { if (webView.visibility == View.VISIBLE) webView.reload(); true }
        else -> super.onOptionsItemSelected(item)
    }

    // ---------- WebView ----------

    private fun buildWebView(): WebView = WebView(this).apply {
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true // localStorage: веб-клиент хранит токен
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.host != null && uri.host == currentHost) return false
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: ActivityNotFoundException) {
                }
                return true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) {
                    showSetup("Не удалось подключиться к серверу. Проверьте адрес и порт.")
                }
            }
        }
    }

    private fun openServer(url: String) {
        currentHost = Uri.parse(url).host
        setupView.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    // ---------- экран настройки сервера ----------

    private fun buildSetupView(): View {
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()

        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(24), px(32), px(24), px(24))
        }
        col.addView(TextView(this).apply {
            text = "VEXORA"
            textSize = 28f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        col.addView(TextView(this).apply {
            text = "Укажите сервер мессенджера"
            textSize = 16f
            setPadding(0, px(4), 0, px(20))
        })

        addressInput = EditText(this).apply {
            hint = "Адрес (IP, домен или https://…)"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setSingleLine()
            setText(prefs.getString("address", ""))
        }
        portInput = EditText(this).apply {
            hint = "Порт (необязательно)"
            inputType = InputType.TYPE_CLASS_NUMBER
            setSingleLine()
            setText(prefs.getString("port", ""))
        }
        errorText = TextView(this).apply {
            setTextColor(Color.parseColor("#D32F2F"))
            setPadding(0, px(8), 0, px(8))
            visibility = View.GONE
        }
        val connect = Button(this).apply {
            text = "Подключиться"
            setOnClickListener { onConnect() }
        }
        col.addView(addressInput, LinearLayout.LayoutParams(-1, -2))
        col.addView(portInput, LinearLayout.LayoutParams(-1, -2))
        col.addView(errorText, LinearLayout.LayoutParams(-1, -2))
        col.addView(connect, LinearLayout.LayoutParams(-1, -2))
        col.addView(TextView(this).apply {
            text = "Эмулятор Android: адрес компьютера — 10.0.2.2, порт 3000."
            textSize = 13f
            setPadding(0, px(16), 0, 0)
        })

        return ScrollView(this).apply {
            isFillViewport = true
            // Фон по умолчанию прозрачный — задаём из темы, чтобы не просвечивал WebView.
            val tv = android.util.TypedValue()
            theme.resolveAttribute(android.R.attr.colorBackground, tv, true)
            setBackgroundColor(tv.data)
            addView(col, ViewGroup.LayoutParams(-1, -2))
        }
    }

    private fun showSetup(error: String?) {
        webView.visibility = View.GONE
        setupView.visibility = View.VISIBLE
        errorText.text = error ?: ""
        errorText.visibility = if (error == null) View.GONE else View.VISIBLE
    }

    private fun onConnect() {
        val address = addressInput.text.toString()
        val port = portInput.text.toString()
        try {
            val url = ServerUrl.build(address, port)
            prefs.edit().putString("address", address).putString("port", port).putString("url", url).apply()
            errorText.visibility = View.GONE
            openServer(url)
        } catch (e: ServerUrl.InvalidInput) {
            showSetup(e.message)
        }
    }

    private fun match() = FrameLayout.LayoutParams(-1, -1)
}
