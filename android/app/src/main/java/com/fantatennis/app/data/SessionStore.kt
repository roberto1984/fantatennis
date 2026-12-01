package com.fantatennis.app.data

import android.content.Context
import androidx.core.content.edit

/**
 * Sessione locale: token JWT e indirizzo del server.
 * In sviluppo il default punta all'emulatore (10.0.2.2 = localhost dell'host).
 */
class SessionStore(context: Context) {

    private val prefs = context.getSharedPreferences("fantatennis", Context.MODE_PRIVATE)

    var token: String?
        get() = prefs.getString(KEY_TOKEN, null)
        set(value) = prefs.edit { if (value == null) remove(KEY_TOKEN) else putString(KEY_TOKEN, value) }

    var baseUrl: String
        get() = prefs.getString(KEY_BASE_URL, null) ?: DEFAULT_BASE_URL
        set(value) = prefs.edit { putString(KEY_BASE_URL, value.trimEnd('/')) }

    var displayName: String?
        get() = prefs.getString(KEY_DISPLAY_NAME, null)
        set(value) = prefs.edit { putString(KEY_DISPLAY_NAME, value) }

    var role: String?
        get() = prefs.getString(KEY_ROLE, null)
        set(value) = prefs.edit { putString(KEY_ROLE, value) }

    fun saveSession(auth: AuthResponse) {
        token = auth.token
        displayName = auth.user.displayName
        role = auth.user.role
    }

    fun clear() {
        token = null
        displayName = null
        role = null
    }

    companion object {
        private const val KEY_TOKEN = "token"
        private const val KEY_BASE_URL = "base_url"
        private const val KEY_DISPLAY_NAME = "display_name"
        private const val KEY_ROLE = "role"
        const val DEFAULT_BASE_URL = "http://10.0.2.2:3000"
    }
}
