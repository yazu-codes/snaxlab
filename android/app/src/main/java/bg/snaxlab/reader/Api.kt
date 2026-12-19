package bg.snaxlab.reader

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/** Thin client for the SNAX Lab reader API on Railway (the /api/reader endpoints). */
class Api(private val server: String, private val token: String?) {

    class Unauthorized : Exception()
    class HttpError(val code: Int) : Exception("HTTP $code")

    private fun call(method: String, path: String, body: JSONObject? = null): String {
        val conn = URL(server.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 8000
            conn.readTimeout = 10000
            conn.setRequestProperty("Accept", "application/json")
            if (token != null) conn.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            if (code == 401) throw Unauthorized()
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            if (code !in 200..299) throw HttpError(code)
            return text
        } finally {
            conn.disconnect()
        }
    }

    data class Pairing(val token: String, val name: String, val canLink: Boolean)

    /** Exchange a one-time pairing code for a device token. Returns null if the code is wrong/expired. */
    fun pair(code: String): Pairing? = try {
        val j = JSONObject(call("POST", "/api/reader/pair", JSONObject().put("code", code)))
        Pairing(j.getString("token"), j.getString("name"), j.optBoolean("canLink"))
    } catch (e: HttpError) {
        if (e.code == 400) null else throw e
    }

    fun me(): JSONObject = JSONObject(call("GET", "/api/reader/me"))

    fun lookup(uid: String): JSONObject = JSONObject(call("POST", "/api/reader/lookup", JSONObject().put("uid", uid)))

    fun collect(orderId: String, memberId: String): JSONObject =
        JSONObject(call("POST", "/api/reader/collect", JSONObject().put("orderId", orderId).put("memberId", memberId)))

    fun search(q: String): JSONArray = JSONArray(call("GET", "/api/reader/search?q=" + URLEncoder.encode(q, "UTF-8")))

    fun link(memberId: String, uid: String): JSONObject =
        JSONObject(call("POST", "/api/reader/link", JSONObject().put("memberId", memberId).put("uid", uid)))

    companion object {
        fun isNetwork(e: Throwable) = e is IOException
    }
}
