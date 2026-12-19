package bg.snaxlab.reader

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.text.InputFilter
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors

/**
 * SNAX Lab counter card reader.
 *
 * Reads the UID of NTAG (and other ISO 14443) cards with Android NFC reader
 * mode and looks the card up on the SNAX Lab server (Railway) through the
 * reader API. Green = valid, red = unknown / inactive / already collected.
 */
class MainActivity : Activity(), NfcAdapter.ReaderCallback {

    private companion object {
        const val GREEN = 0xFF16A34A.toInt()
        const val RED = 0xFFDC2626.toInt()
        const val INK = 0xFF1F1A17.toInt()
        const val BRAND = 0xFFE4572E.toInt()
        const val CREAM = 0xFFFDF6EC.toInt()
        const val IDLE_MS = 20_000L
        const val DEBOUNCE_MS = 2_500L
    }

    private sealed class Mode {
        object Scan : Mode()
        object LinkSearch : Mode()
        data class LinkTap(val id: String, val name: String, val hasNfc: Boolean) : Mode()
    }

    private lateinit var prefs: SharedPreferences
    private var nfc: NfcAdapter? = null
    private val ui = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private var tone: ToneGenerator? = null

    private var lang = "bg"
    private val s get() = Strings(lang)
    private var mode: Mode = Mode.Scan
        set(v) {
            field = v
            lastUid = ""
            lastAt = 0
        }
    private var lastUid = ""
    private var lastAt = 0L
    private var result: JSONObject? = null
    private var message: String? = null
    private var tint = INK
    private var offline = false
    private var busy = false
    private var searchQuery = ""
    private var searchResults: List<JSONObject> = emptyList()
    private val idle = Runnable {
        result = null
        message = null
        tint = INK
        render()
    }

    private val server get() = prefs.getString("server", BuildConfig.DEFAULT_SERVER)!!
    private val token get() = prefs.getString("token", null)
    private val api get() = Api(server, token)

    // ---------------- Lifecycle ----------------

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences("snax", Context.MODE_PRIVATE)
        lang = prefs.getString("lang", "bg")!!
        nfc = NfcAdapter.getDefaultAdapter(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        try {
            tone = ToneGenerator(AudioManager.STREAM_MUSIC, 90)
        } catch (_: Exception) {}
        handlePairLink(intent)
        render()
        refreshMe()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handlePairLink(intent)
    }

    override fun onResume() {
        super.onResume()
        val flags = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V or
            NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
        val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 300) }
        try {
            nfc?.enableReaderMode(this, this, flags, extras)
        } catch (_: Exception) {}
        render()
    }

    override fun onPause() {
        super.onPause()
        try {
            nfc?.disableReaderMode(this)
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        super.onDestroy()
        tone?.release()
        io.shutdown()
    }

    // ---------------- NFC ----------------

    override fun onTagDiscovered(tag: Tag) {
        val uid = tag.id.joinToString("") { "%02X".format(it) }
        ui.post { onCard(uid) }
    }

    private fun onCard(uid: String) {
        if (token == null) return
        val now = System.currentTimeMillis()
        if (uid == lastUid && now - lastAt < DEBOUNCE_MS) return
        lastUid = uid
        lastAt = now
        when (val m = mode) {
            is Mode.LinkTap -> run(
                work = { api.link(m.id, uid) },
                done = { r ->
                    if (r.optBoolean("ok")) {
                        feedback(true)
                        message = "${s.linked} ${m.name}"
                        tint = GREEN
                        mode = Mode.Scan
                        searchQuery = ""
                        searchResults = emptyList()
                    } else {
                        feedback(false)
                        message = if (r.optString("error") == "uidInUse") s.uidInUse else s.serverError
                        tint = RED
                    }
                    armIdle()
                },
            )
            Mode.Scan -> run(
                work = { api.lookup(uid) },
                done = { r ->
                    result = r
                    message = null
                    val bad = !r.optBoolean("ok") || todayStatus(r) == "COLLECTED"
                    tint = if (bad) RED else GREEN
                    feedback(!bad)
                    armIdle()
                },
            )
            Mode.LinkSearch -> Unit
        }
    }

    private fun todayStatus(r: JSONObject): String? =
        r.optJSONObject("today")?.optString("status")

    // ---------------- Networking helper ----------------

    private fun <T> run(work: () -> T, done: (T) -> Unit) {
        busy = true
        render()
        io.execute {
            try {
                val out = work()
                ui.post {
                    busy = false
                    offline = false
                    done(out)
                    render()
                }
            } catch (e: Api.Unauthorized) {
                ui.post {
                    busy = false
                    prefs.edit().remove("token").apply()
                    message = s.unpaired
                    result = null
                    tint = INK
                    render()
                }
            } catch (e: Exception) {
                ui.post {
                    busy = false
                    if (Api.isNetwork(e)) offline = true else message = s.serverError
                    feedback(false)
                    render()
                }
            }
        }
    }

    private fun refreshMe() {
        if (token == null) return
        io.execute {
            try {
                val me = api.me()
                ui.post {
                    prefs.edit().putString("name", me.optString("name")).putBoolean("canLink", me.optBoolean("canLink")).apply()
                    offline = false
                    render()
                }
            } catch (e: Api.Unauthorized) {
                ui.post {
                    prefs.edit().remove("token").apply()
                    message = s.unpaired
                    render()
                }
            } catch (_: Exception) {
                ui.post { offline = true; render() }
            }
        }
    }

    // ---------------- Pairing ----------------

    private fun handlePairLink(intent: Intent?) {
        val data: Uri = intent?.data ?: return
        if (data.scheme != "snaxlab" || data.host != "pair") return
        val code = data.getQueryParameter("code") ?: return
        data.getQueryParameter("server")?.takeIf { it.startsWith("https://") || it.startsWith("http://") }?.let {
            prefs.edit().putString("server", it.trimEnd('/')).apply()
        }
        doPair(code)
    }

    private fun doPair(code: String) {
        message = s.pairing
        val srv = server
        render()
        io.execute {
            try {
                val p = Api(srv, null).pair(code.trim().uppercase())
                ui.post {
                    if (p == null) {
                        message = s.badCode
                    } else {
                        prefs.edit().putString("token", p.token).putString("name", p.name).putBoolean("canLink", p.canLink).apply()
                        message = null
                        offline = false
                    }
                    render()
                }
            } catch (e: Exception) {
                ui.post {
                    message = if (Api.isNetwork(e)) s.offline else s.serverError
                    render()
                }
            }
        }
    }

    // ---------------- Feedback ----------------

    private fun feedback(ok: Boolean) {
        if (prefs.getBoolean("sound", true)) {
            try {
                tone?.startTone(if (ok) ToneGenerator.TONE_PROP_ACK else ToneGenerator.TONE_SUP_ERROR, if (ok) 200 else 400)
            } catch (_: Exception) {}
        }
        try {
            val vib: Vibrator? = if (Build.VERSION.SDK_INT >= 31) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
            } else {
                @Suppress("DEPRECATION") getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            }
            val effect = if (ok) VibrationEffect.createOneShot(80, VibrationEffect.DEFAULT_AMPLITUDE)
            else VibrationEffect.createWaveform(longArrayOf(0, 120, 60, 120), -1)
            vib?.vibrate(effect)
        } catch (_: Exception) {}
    }

    private fun armIdle() {
        ui.removeCallbacks(idle)
        ui.postDelayed(idle, IDLE_MS)
    }

    // ---------------- UI ----------------

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()

    private fun text(str: String, sp: Float, bold: Boolean = false, color: Int = Color.WHITE, center: Boolean = true) =
        TextView(this).apply {
            text = str
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
            gravity = if (center) Gravity.CENTER_HORIZONTAL else Gravity.START
        }

    private fun pill(bg: Int, radius: Int = 16, stroke: Int? = null) = GradientDrawable().apply {
        setColor(bg)
        cornerRadius = dp(radius).toFloat()
        if (stroke != null) setStroke(dp(1), stroke)
    }

    private fun button(label: String, bg: Int, fg: Int, sp: Float = 18f, outline: Boolean = false, onClick: () -> Unit) =
        Button(this).apply {
            text = label
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
            setTextColor(fg)
            typeface = Typeface.DEFAULT_BOLD
            background = if (outline) pill(Color.TRANSPARENT, 12, 0x66FFFFFF) else pill(bg)
            setPadding(dp(18), dp(12), dp(18), dp(12))
            isEnabled = !busy
            setOnClickListener { onClick() }
        }

    private fun vspace(h: Int) = View(this).apply { layoutParams = LinearLayout.LayoutParams(1, dp(h)) }

    private fun lp(w: Int = ViewGroup.LayoutParams.MATCH_PARENT, h: Int = ViewGroup.LayoutParams.WRAP_CONTENT) =
        LinearLayout.LayoutParams(w, h)

    private fun render() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(if (token == null) INK else tint)
        }
        window.statusBarColor = if (token == null) INK else tint
        window.navigationBarColor = if (token == null) INK else tint
        root.addView(header())
        if (offline) root.addView(text(s.offline, 15f, true, INK).apply {
            setBackgroundColor(0xFFFBBF24.toInt())
            setPadding(dp(12), dp(8), dp(12), dp(8))
        }, lp())

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(16), dp(24), dp(16))
        }
        when {
            token == null -> setupScreen(body)
            nfc == null -> body.addView(text(s.noNfc, 22f, true))
            nfc?.isEnabled != true -> {
                body.addView(text(s.nfcOff, 22f, true))
                body.addView(vspace(20))
                body.addView(button(s.openSettings, BRAND, Color.WHITE) {
                    startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
                })
            }
            mode is Mode.LinkSearch -> linkSearchScreen(body)
            mode is Mode.LinkTap -> linkTapScreen(body, mode as Mode.LinkTap)
            result != null -> resultScreen(body, result!!)
            else -> readyScreen(body)
        }
        val scroll = ScrollView(this).apply {
            isFillViewport = true
            addView(body, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        }
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        if (token != null) root.addView(footer())
        setContentView(root)
    }

    private fun header(): View {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(12), dp(10))
        }
        val title = text("SNAX Lab  ·  " + (prefs.getString("name", null)?.takeIf { token != null } ?: s.appTitle), 15f, true, Color.WHITE, false)
        bar.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val soundOn = prefs.getBoolean("sound", true)
        bar.addView(smallToggle("${s.sound} " + if (soundOn) "✓" else "✕", false) {
            prefs.edit().putBoolean("sound", !soundOn).apply(); render()
        })
        for (l in listOf("bg", "en")) bar.addView(smallToggle(l.uppercase(), l == lang) {
            lang = l
            prefs.edit().putString("lang", l).apply()
            render()
        })
        return bar
    }

    private fun smallToggle(label: String, active: Boolean, onClick: () -> Unit) = TextView(this).apply {
        text = label
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        setTextColor(if (active) INK else Color.WHITE)
        background = if (active) pill(Color.WHITE, 8) else pill(Color.TRANSPARENT, 8, 0x66FFFFFF)
        setPadding(dp(10), dp(6), dp(10), dp(6))
        setOnClickListener { onClick() }
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(6) }
    }

    private fun footer(): View {
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(12))
        }
        if (prefs.getBoolean("canLink", false)) {
            val label = if (mode is Mode.Scan) s.linkMode else s.scanMode
            bar.addView(button(label, Color.TRANSPARENT, Color.WHITE, 15f, outline = true) {
                ui.removeCallbacks(idle)
                result = null
                message = null
                tint = INK
                mode = if (mode is Mode.Scan) Mode.LinkSearch else Mode.Scan
                render()
            })
        }
        bar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        bar.addView(text(s.unpair, 13f, false, 0xAAFFFFFF.toInt()).apply {
            setPadding(dp(8), dp(8), dp(8), dp(8))
            setOnClickListener {
                AlertDialog.Builder(this@MainActivity)
                    .setMessage(s.unpairConfirm)
                    .setPositiveButton(s.yes) { _, _ ->
                        prefs.edit().remove("token").remove("name").apply()
                        mode = Mode.Scan
                        result = null
                        tint = INK
                        render()
                    }
                    .setNegativeButton(s.no, null)
                    .show()
            }
        })
        return bar
    }

    private fun setupScreen(body: LinearLayout) {
        body.addView(text(s.appTitle, 30f, true))
        body.addView(vspace(12))
        body.addView(text(s.enterCode, 16f, false, 0xCCFFFFFF.toInt()))
        body.addView(vspace(24))

        val codeField = EditText(this).apply {
            hint = "XXXXXXXX"
            setHintTextColor(0x55000000)
            setTextColor(INK)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f)
            typeface = Typeface.MONOSPACE
            letterSpacing = 0.25f
            gravity = Gravity.CENTER
            filters = arrayOf(InputFilter.LengthFilter(8), InputFilter.AllCaps())
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            background = pill(Color.WHITE)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            contentDescription = s.pairCode
        }
        body.addView(codeField, lp())
        body.addView(vspace(16))
        body.addView(button(s.pair, BRAND, Color.WHITE, 20f) {
            hideKeyboard(codeField)
            doPair(codeField.text.toString())
        }, lp())
        message?.let {
            body.addView(vspace(16))
            body.addView(text(it, 16f, true, 0xFFFCA5A5.toInt()))
        }

        body.addView(vspace(32))
        body.addView(text(s.server, 13f, false, 0x99FFFFFF.toInt()))
        val serverField = EditText(this).apply {
            setText(server)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            imeOptions = EditorInfo.IME_ACTION_DONE
            background = pill(Color.TRANSPARENT, 12, 0x44FFFFFF)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            setOnFocusChangeListener { v, has ->
                if (!has) saveServer((v as EditText).text.toString())
            }
            setOnEditorActionListener { v, _, _ -> saveServer(v.text.toString()); hideKeyboard(v); true }
        }
        body.addView(serverField, lp())
    }

    private fun saveServer(raw: String) {
        val v = raw.trim().trimEnd('/')
        if (v.startsWith("https://") || v.startsWith("http://")) prefs.edit().putString("server", v).apply()
    }

    private fun hideKeyboard(v: View) {
        (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(v.windowToken, 0)
    }

    private fun readyScreen(body: LinearLayout) {
        body.addView(nfcRing())
        body.addView(vspace(28))
        body.addView(text(s.ready, 34f, true))
        message?.let {
            body.addView(vspace(18))
            body.addView(text(it, 18f, true).apply {
                background = pill(0x33000000)
                setPadding(dp(16), dp(10), dp(16), dp(10))
            })
        }
    }

    private fun nfcRing(): View = FrameLayout(this).apply {
        val size = dp(170)
        layoutParams = LinearLayout.LayoutParams(size, size).apply { gravity = Gravity.CENTER_HORIZONTAL }
        addView(View(context).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0x22FFFFFF) } },
            FrameLayout.LayoutParams(size, size))
        val mid = dp(110)
        addView(View(context).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setStroke(dp(4), 0xBBFFFFFF.toInt()) } },
            FrameLayout.LayoutParams(mid, mid, Gravity.CENTER))
        val dot = dp(46)
        addView(View(context).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(BRAND) } },
            FrameLayout.LayoutParams(dot, dot, Gravity.CENTER))
    }

    private fun name(o: JSONObject?) = if (o == null) "" else if (lang == "bg") o.optString("nameBg") else o.optString("nameEn")

    private fun resultScreen(body: LinearLayout, r: JSONObject) {
        if (!r.optBoolean("ok")) {
            body.addView(text(if (r.optString("reason") == "inactive") s.inactive else s.notFound, 44f, true))
            return
        }
        val m = r.getJSONObject("member")
        body.addView(text(s.validCard, 14f, false, 0xDDFFFFFF.toInt()))
        body.addView(vspace(8))
        body.addView(text(m.optString("name"), 42f, true))
        val isChild = m.optString("type") == "CHILD"
        body.addView(text(if (isChild) "${s.grade} ${m.optInt("grade")}" else s.adult, 20f, false, 0xEEFFFFFF.toInt()))

        val al = r.optJSONArray("allergens")
        if (al != null && al.length() > 0) {
            val names = (0 until al.length()).joinToString(", ") { name(al.getJSONObject(it)) }
            body.addView(vspace(16))
            body.addView(text("⚠ ${s.allergies}: $names", 20f, true, RED).apply {
                background = pill(Color.WHITE)
                setPadding(dp(18), dp(10), dp(18), dp(10))
            }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { gravity = Gravity.CENTER_HORIZONTAL })
        }

        if (!isChild) return
        body.addView(vspace(20))
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = pill(0x33000000, 24)
            setPadding(dp(20), dp(18), dp(20), dp(20))
        }
        box.addView(text(s.today, 14f, false, 0xDDFFFFFF.toInt()))
        val t = r.optJSONObject("today")
        when {
            t == null -> box.addView(text(s.noMeal, 24f))
            t.optString("status") == "SKIPPED" -> box.addView(text(s.skipped, 24f))
            else -> {
                val item = t.optJSONObject("item")
                box.addView(vspace(6))
                box.addView(text(if (item != null) name(item) else s.noSafe, 34f, true))
                box.addView(vspace(14))
                if (t.optString("status") == "COLLECTED") {
                    val label = if (message == s.collectedNow) s.collectedNow else "${s.already} ${time(t.optString("collectedAt"))}"
                    box.addView(text(label, 24f, true))
                } else {
                    box.addView(button(s.collect, Color.WHITE, GREEN, 22f) {
                        run(
                            work = { api.collect(t.getString("orderId"), m.getString("id")) },
                            done = { res ->
                                result = res
                                message = s.collectedNow
                                tint = GREEN
                                feedback(true)
                                armIdle()
                            },
                        )
                    }, lp())
                }
            }
        }
        body.addView(box, lp())
    }

    private fun time(iso: String): String = try {
        val inFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
        val d = inFmt.parse(iso.take(19))!!
        SimpleDateFormat("HH:mm", Locale.US).apply { timeZone = TimeZone.getTimeZone("Europe/Sofia") }.format(d)
    } catch (_: Exception) {
        ""
    }

    private fun linkSearchScreen(body: LinearLayout) {
        body.gravity = Gravity.TOP
        body.addView(text(s.linkMode, 26f, true))
        body.addView(vspace(16))
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val field = EditText(this).apply {
            setText(searchQuery)
            hint = s.searchHint
            setTextColor(INK)
            setHintTextColor(0x77000000)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            background = pill(Color.WHITE, 12)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            imeOptions = EditorInfo.IME_ACTION_SEARCH
        }
        val doSearch = {
            searchQuery = field.text.toString()
            hideKeyboard(field)
            run(work = { api.search(searchQuery) }, done = { arr ->
                searchResults = (0 until arr.length()).map { arr.getJSONObject(it) }
                if (searchResults.isEmpty()) message = s.noResults else message = null
            })
        }
        field.setOnEditorActionListener { _, action, ev ->
            if (action == EditorInfo.IME_ACTION_SEARCH || ev?.keyCode == KeyEvent.KEYCODE_ENTER) { doSearch(); true } else false
        }
        row.addView(field, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(button(s.search, BRAND, Color.WHITE, 16f) { doSearch() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dp(8) })
        body.addView(row, lp())
        body.addView(vspace(12))
        message?.let { body.addView(text(it, 16f, false, 0xCCFFFFFF.toInt())) }
        for (f in searchResults) {
            val full = "${f.optString("firstName")} ${f.optString("lastName")}".trim()
            val sub = (if (f.optString("type") == "CHILD") "${s.grade} ${f.optInt("grade")}" else s.adult) +
                if (f.optBoolean("hasNfc")) "  ·  NFC ✓" else ""
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = pill(0x22FFFFFF, 12)
                setPadding(dp(16), dp(12), dp(16), dp(12))
                addView(text(full, 19f, true, Color.WHITE, false))
                addView(text(sub, 14f, false, 0xBBFFFFFF.toInt(), false))
                setOnClickListener {
                    message = null
                    mode = Mode.LinkTap(f.getString("id"), full, f.optBoolean("hasNfc"))
                    render()
                }
            }
            body.addView(item, lp().apply { topMargin = dp(8) })
        }
    }

    private fun linkTapScreen(body: LinearLayout, m: Mode.LinkTap) {
        body.addView(nfcRing())
        body.addView(vspace(24))
        body.addView(text("${s.tapToLink}\n${m.name}", 26f, true))
        if (m.hasNfc) {
            body.addView(vspace(8))
            body.addView(text("${m.name} ${s.replaces}", 15f, false, 0xCCFFFFFF.toInt()))
        }
        message?.let {
            body.addView(vspace(16))
            body.addView(text(it, 18f, true).apply {
                background = pill(0x33000000)
                setPadding(dp(16), dp(10), dp(16), dp(10))
            })
        }
    }
}
