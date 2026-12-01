package com.fantatennis.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(val username: String, val password: String)

@Serializable
data class UserDto(
    val id: Int,
    val username: String,
    val displayName: String,
    val role: String,
)

@Serializable
data class AuthResponse(val token: String, val user: UserDto)

@Serializable
data class SeasonDto(
    val id: Int,
    val name: String,
    val tiebreak3: String,
)

@Serializable
data class PlayerDto(
    val id: Int,
    val name: String,
    val country: String? = null,
)

@Serializable
data class TournamentDto(
    val id: Int,
    val name: String,
    val category: String,
    @SerialName("week_label") val weekLabel: String,
    @SerialName("first_match_at") val firstMatchAt: String,
    val status: String,
)

@Serializable
data class LineupSubmissionDto(
    val sets: List<List<Int>>,
    val reserves: List<Int> = emptyList(),
)

@Serializable
data class LineupDto(
    val userId: Int,
    val inherited: Boolean = false,
    val submittedAt: String? = null,
    val submission: LineupSubmissionDto,
)

@Serializable
data class StandingDto(
    val userId: Int,
    val username: String,
    val displayName: String,
    val played: Int,
    val wins: Int,
    val losses: Int,
    val weeklyPoints: Int,
    val setsWon: Int,
    val setsLost: Int,
    val gamesWon: Int,
    val gamesLost: Int,
)

@Serializable
data class PairPlayerDto(
    val playerId: Int,
    val name: String,
    val atpPoints: Int,
    val played: Boolean = false,
    val retired: Boolean = false,
)

@Serializable
data class PairDto(
    val pairIndex: Int,
    val home: PairPlayerDto,
    val away: PairPlayerDto,
    val winner: String,
    val reason: String,
)

@Serializable
data class SetDetailDto(
    val setIndex: Int,
    val homeBreaks: Int,
    val awayBreaks: Int,
    val homeGames: Int,
    val awayGames: Int,
    val tiebreak: Boolean = false,
    val tiebreakReason: String? = null,
    val pairs: List<PairDto> = emptyList(),
)

@Serializable
data class SubstitutionDto(
    val side: String,
    val setIndex: Int,
    val slotIndex: Int,
    val out: PairPlayerNameDto,
    val `in`: PairPlayerNameDto? = null,
)

@Serializable
data class PairPlayerNameDto(val playerId: Int, val name: String)

@Serializable
data class InheritedDto(val home: Boolean = false, val away: Boolean = false)

@Serializable
data class ResultDetailDto(
    val sets: List<SetDetailDto> = emptyList(),
    val substitutions: List<SubstitutionDto> = emptyList(),
    val servedFirst: String = "HOME",
    val inherited: InheritedDto = InheritedDto(),
)

@Serializable
data class ResultDto(
    val fixtureId: Int,
    val winnerUserId: Int,
    val homeUserId: Int,
    val awayUserId: Int,
    val homeSets: Int,
    val awaySets: Int,
    val homeGames: Int,
    val awayGames: Int,
    val winnerPoints: Int = 0,
    val computedAt: String? = null,
    val detail: ResultDetailDto? = null,
)

@Serializable
data class FixtureDto(
    val id: Int,
    val matchday: Int,
    val homeUserId: Int,
    val awayUserId: Int,
    val result: ResultDto? = null,
)

@Serializable
data class ScoreboardDto(
    val tournament: TournamentDto,
    val fixtures: List<FixtureDto> = emptyList(),
)

@Serializable
data class ParticipantDto(
    val id: Int,
    val username: String,
    val displayName: String,
)
