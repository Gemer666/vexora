package ru.vexora.app

import java.net.URI

/** Та же логика, что в clients/desktop/lib.js: адрес + необязательный порт -> origin сервера. */
object ServerUrl {
    private val schemeRe = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://")
    private val localRe = Regex("^(localhost|\\d{1,3}(\\.\\d{1,3}){3})(:\\d+)?(/|$)", RegexOption.IGNORE_CASE)

    class InvalidInput(message: String) : Exception(message)

    fun build(address: String, port: String): String {
        var s = address.trim()
        if (s.isEmpty()) throw InvalidInput("Введите адрес сервера")
        if (!schemeRe.containsMatchIn(s)) {
            s = (if (localRe.containsMatchIn(s)) "http://" else "https://") + s
        }
        val uri = try { URI(s) } catch (e: Exception) { throw InvalidInput("Некорректный адрес сервера") }
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") {
            throw InvalidInput("Допустимы только адреса http:// и https://")
        }
        val host = uri.host ?: throw InvalidInput("Некорректный адрес сервера")

        var p = uri.port
        val ps = port.trim()
        if (ps.isNotEmpty()) {
            p = ps.toIntOrNull()?.takeIf { it in 1..65535 && ps.length <= 5 }
                ?: throw InvalidInput("Порт: число от 1 до 65535")
        }
        if ((scheme == "http" && p == 80) || (scheme == "https" && p == 443)) p = -1
        return "$scheme://$host" + (if (p > 0) ":$p" else "") + "/"
    }
}
