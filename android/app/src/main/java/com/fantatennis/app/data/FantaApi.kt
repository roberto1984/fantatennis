package com.fantatennis.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

class ApiException(message: String, val status: Int? = null) : Exception(message)

/** Client REST minimale su OkHttp + kotlinx.serialization. */
class FantaApi(private val session: SessionStore) {

    private val mediaType = "application/json; charset=utf-8".toMediaType()

    @PublishedApi
    internal val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        encodeDefaults = true
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    @PublishedApi
    internal suspend fun raw(method: String, path: String, body: String? = null): String =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder().url(session.baseUrl + path)
            session.token?.let { builder.header("Authorization", "Bearer $it") }
            val payload = when {
                body != null -> body.toRequestBody(mediaType)
                method == "POST" || method == "PUT" -> "{}".toRequestBody(mediaType)
                else -> null
            }
            builder.method(method, payload)
            client.newCall(builder.build()).execute().use { response ->
                val text = response.body.string()
                if (!response.isSuccessful) {
                    val message = runCatching {
                        json.parseToJsonElement(text).jsonObject["error"]?.jsonPrimitive?.content
                    }.getOrNull()
                    throw ApiException(message ?: "Errore HTTP ${response.code}", response.code)
                }
                text
            }
        }

    suspend fun login(username: String, password: String): AuthResponse {
        val body = json.encodeToString(LoginRequest(username, password))
        return json.decodeFromString(raw("POST", "/api/auth/login", body))
    }

    suspend fun register(username: String, displayName: String, password: String): AuthResponse {
        val payload = """{"username":${json.encodeToString(username)},"displayName":${json.encodeToString(displayName)},"password":${json.encodeToString(password)}}"""
        return json.decodeFromString(raw("POST", "/api/auth/register", payload))
    }

    suspend fun me(): UserDto = json.decodeFromString(raw("GET", "/api/me"))

    suspend fun season(): SeasonDto = json.decodeFromString(raw("GET", "/api/season"))

    suspend fun tournaments(): List<TournamentDto> = json.decodeFromString(raw("GET", "/api/tournaments"))

    suspend fun players(): List<PlayerDto> = json.decodeFromString(raw("GET", "/api/players"))

    suspend fun roster(userId: Int? = null): List<PlayerDto> =
        json.decodeFromString(raw("GET", "/api/roster" + (userId?.let { "?userId=$it" } ?: "")))

    suspend fun setRoster(playerIds: List<Int>): List<PlayerDto> {
        val body = """{"playerIds":[${playerIds.joinToString(",")}]}"""
        return json.decodeFromString(raw("PUT", "/api/roster", body))
    }

    suspend fun lineup(tournamentId: Int, userId: Int? = null): LineupDto? =
        json.decodeFromString(
            raw("GET", "/api/tournaments/$tournamentId/lineup" + (userId?.let { "?userId=$it" } ?: "")),
        )

    suspend fun saveLineup(tournamentId: Int, submission: LineupSubmissionDto): LineupDto {
        val body = json.encodeToString(submission)
        val response = raw("PUT", "/api/tournaments/$tournamentId/lineup", body)
        return json.parseToJsonElement(response).jsonObject["lineup"]!!.let {
            json.decodeFromJsonElement(LineupDto.serializer(), it)
        }
    }

    suspend fun scoreboard(tournamentId: Int): ScoreboardDto =
        json.decodeFromString(raw("GET", "/api/tournaments/$tournamentId/scoreboard"))

    suspend fun standings(): List<StandingDto> = json.decodeFromString(raw("GET", "/api/standings"))

    suspend fun participants(): List<ParticipantDto> =
        json.decodeFromString(raw("GET", "/api/participants"))

    suspend fun scoreFixture(fixtureId: Int): ResultDto =
        json.decodeFromString(raw("POST", "/api/fixtures/$fixtureId/score"))

    suspend fun setTournamentEntries(tournamentId: Int, entriesJson: String): String =
        raw("PUT", "/api/tournaments/$tournamentId/entries", entriesJson)
}
