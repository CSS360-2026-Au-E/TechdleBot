import path from "path";
import { startGame } from "../game/start";
import { createGameStore } from "../game/store";
import { submitGuess, attemptsLeft, STATUS } from "../game/game";
import { formatFeedback } from "../game/feedback";
import { recordResult, isAbandoned, formatStreak } from "../game/streak";
import { createChallenge, acceptChallenge, submitChallengeGuess, challengeResult, RESULT} from "../game/challenge";
import { streakKey, rankLeaderboard, formatLeaderboard } from "../game/leaderboard";

const COMMANDS = ["techdle", "guess", "streak", "leaderboard", "challenge", "accept", "cguess", "cleaderboard"];
// The other player needs to see these, so they aren't ephemeral.
const PUBLIC_COMMANDS = ["challenge", "accept"];

function gameStorePath() {
  return process.env.TECHDLE_GAME_STORE ||
    path.join(process.cwd(), "data", "techdle-games.json");
}

// Streaks and challenges live in their own files next to the saved games.
function streakStorePath() {
  return process.env.TECHDLE_STREAK_STORE ||
    path.join(path.dirname(gameStorePath()), "techdle-streaks.json");
}

function challengeStorePath() {
  return process.env.TECHDLE_CHALLENGE_STORE ||
    path.join(path.dirname(gameStorePath()), "techdle-challenges.json");
}

const mention = id => `<@${id}>`;

// Saves a streak change. A failed streak save is logged but never hides the
// game result, which has already been saved.
function saveStreak(client, key, update) {
  try {
    const streak = update(client.techdleStreaks.get(key));
    client.techdleStreaks.set(key, streak);
    return streak;
  } catch (error) {
    console.error("Techdle streak save failed:", error.message);
    return null;
  }
}

// /challenge always replaces any previous challenge for both players, same
// as /techdle does for a solo game.
async function handleChallenge(interaction, client, key) {
  const opponent = interaction.options.getUser("player", true);
  const created = createChallenge(key, opponent.id);
  if (!created.ok) return interaction.editReply({ content: created.error });

  client.techdleChallenges.set(key, created.challenge);
  client.techdleChallenges.set(opponent.id, created.challenge);
  return interaction.editReply({
    content: `${mention(opponent.id)}, ${mention(key)} has challenged you to a head-to-head Techdle! Use /accept to play.`,
  });
}

async function handleAccept(interaction, client, key) {
  const result = acceptChallenge(client.techdleChallenges.get(key), key);
  if (!result.ok) return interaction.editReply({ content: result.error });

  client.techdleChallenges.set(result.challenge.challenger, result.challenge);
  client.techdleChallenges.set(result.challenge.opponent, result.challenge);
  return interaction.editReply({ content: "Challenge accepted! Use /cguess to play your six guesses." });
}

function formatChallengeGrid(challenge, userId) {
  const guesses = challenge.games[userId].guesses;
  return guesses.length
    ? guesses.map(({ feedback }) => formatFeedback(feedback)).join("\n")
    : "No guesses yet.";
}

function announceResult(challenge) {
  const { challenger, opponent, answer } = challenge;
  const outcome = challengeResult(challenge);
  const line = outcome === RESULT.TIE
    ? `🤝 Tie between ${mention(challenger)} and ${mention(opponent)}!`
    : `🏆 ${mention(outcome === RESULT.CHALLENGER ? challenger : opponent)} wins!`;
  return `${line} The word was ${answer.toUpperCase()}.\n\n` +
  `${mention(challenger)}'s guesses:\n${formatChallengeGrid(challenge, challenger)}\n\n` +
  `${mention(opponent)}'s guesses:\n${formatChallengeGrid(challenge, opponent)}`;
}

async function handleChallengeGuess(interaction, client, key) {
  const challenge = client.techdleChallenges.get(key);
  const result = submitChallengeGuess(challenge, key, interaction.options.getString("word", true));
  if (!result.ok) return interaction.editReply({ content: result.error });

  client.techdleChallenges.set(result.challenge.challenger, result.challenge);
  client.techdleChallenges.set(result.challenge.opponent, result.challenge);

  const game = result.challenge.games[key];
  const row = formatFeedback(result.feedback);
  const content = game.status === STATUS.PLAYING
    ? `${row} (Guess ${game.guesses.length}/${game.maxAttempts})`
    : `${row}\n${game.status === STATUS.WON ? "🎉 You solved it!" : "No attempts left."}`;
  await interaction.editReply({ content });

  // Private feedback above still goes to whoever just guessed; the result
  // is only announced once the challenge is finished.
  if (result.finished) {
    const outcome = challengeResult(result.challenge);
    if (outcome !== RESULT.TIE) {
      const winner = outcome === RESULT.CHALLENGER ? result.challenge.challenger : result.challenge.opponent;
      const winKey = streakKey(interaction.guildId, winner);
      client.techdleChallengeWins.set(winKey, (client.techdleChallengeWins.get(winKey) || 0) + 1);
    }
    await interaction.followUp({ content: announceResult(result.challenge) });
  }
}

export async function handleStart(interaction, client) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== "techdle") return;
  return handleInteraction(interaction, client);
}

export async function handleInteraction(interaction, client) {
  if (
    !interaction.isChatInputCommand() ||
    !COMMANDS.includes(interaction.commandName)
  ) {
    return;
  }

  try {
    await interaction.deferReply({ ephemeral: !PUBLIC_COMMANDS.includes(interaction.commandName) });

    // Load saved games, streaks and challenges only when first needed.
    if (!client.techdleGames) {
      client.techdleGames = createGameStore(gameStorePath());
    }
    if (!client.techdleStreaks) {
      client.techdleStreaks = createGameStore(streakStorePath());
    }
    if (!client.techdleChallenges) {
      client.techdleChallenges = createGameStore(challengeStorePath());
    }
    if (!client.techdleChallengeWins) {
      client.techdleChallengeWins = createGameStore(path.join(path.dirname(gameStorePath()), "techdle-challenge-wins.json"));
    }

    const key = interaction.user.id;
    // Streaks are saved per server so each server gets its own leaderboard.
    const streakId = streakKey(interaction.guildId, key);
    if (interaction.commandName === "streak") {
      await interaction.editReply({ content: formatStreak(client.techdleStreaks.get(streakId)) });
      return;
    }

    if (interaction.commandName === "leaderboard") {
      if (!interaction.guildId) {
        await interaction.editReply({ content: "Use /leaderboard in a server to see its leaderboard." });
        return;
      }
      const rows = rankLeaderboard(client.techdleStreaks.entries(), interaction.guildId);
      // Show names without pinging anyone on the list.
      await interaction.editReply({ content: formatLeaderboard(rows), allowedMentions: { parse: [] } });
      return;
    }

    if (interaction.commandName === "cleaderboard") {
      if (!interaction.guildId) {
        await interaction.editReply({ content: "Use /cleaderboard in a server to see its leaderboard." });
        return;
      }
      const wins = client.techdleChallengeWins.entries().map(([id, count]) => [id, { best: count }]);
      const lines = rankLeaderboard(wins, interaction.guildId)
        .map(({ rank, userId, best }) => `${rank}. <@${userId}> ${best} ${best === 1 ? "win" : "wins"}`);
      const content = lines.length
        ? ["⚔️ Techdle Head-to-Head Leaderboard", ...lines].join("\n")
        : "⚔️ No challenge wins yet. Challenge someone with /challenge.";
      await interaction.editReply({ content, allowedMentions: { parse: [] } });
      return;
    }

    if (interaction.commandName === "challenge") return await handleChallenge(interaction, client, key);
    if (interaction.commandName === "accept") return await handleAccept(interaction, client, key);
    if (interaction.commandName === "cguess") return await handleChallengeGuess(interaction, client, key);

    if (interaction.commandName === "techdle") {
      const abandoned = isAbandoned(client.techdleGames.get(key));
      startGame(key, client.techdleGames);

      const commandHelp = [
        "Available commands:",
        "`/techdle` — Start a fresh solo game.",
        "`/guess word:<word>` — Guess in your solo game.",
        "`/streak` — See your current and best solo win streak.",
        "`/leaderboard` — See the server's best solo streaks.",
        "`/cleaderboard` — See the server's head-to-head challenge wins.",
        "`/challenge player:<player>` — Invite someone to a challenge.",
        "`/accept` — Accept a challenge invitation.",
        "`/cguess word:<word>` — Guess in your challenge.",
      ].join("\n");

      let content =
        "Techdle started! Guess the five-letter tech word in 6 attempts. " +
        "Every /techdle starts a new game and replaces your previous game.\n" +
        "Use /guess and enter your word to play.\n\n" +
        commandHelp;

      if (abandoned && client.techdleStreaks.get(streakId)?.current > 0) {
        const streak = saveStreak(client, streakId, s => recordResult(s, STATUS.LOST));
        if (streak) {
          content += `\nYour last game wasn't finished, so your win streak reset to 0 (best ${streak.best}).`;
        }
      }

      await interaction.editReply({ content });
      return;
    }

    // Keep load, submit and save together with no await between them. This
    // prevents overlapping commands in one process from overwriting a guess.
    const game = client.techdleGames.get(key);
    if (!game) {
      await interaction.editReply({ content: "Start a game with /techdle first." });
      return;
    }
    const result = submitGuess(game, interaction.options.getString("word", true));
    if (!result.ok) {
      await interaction.editReply({ content: result.error });
      return;
    }
    client.techdleGames.set(key, result.game);

    // A finished game can't take more guesses, so each game is counted once.
    const finished = result.game.status !== STATUS.PLAYING;
    const streak = finished
      ? saveStreak(client, streakId, s => recordResult(s, result.game.status))
      : null;

    const row = formatFeedback(result.feedback);
    const count = result.game.guesses.length;
    let content;
    if (result.game.status === STATUS.WON) {
      content = `${row}\n🎉 You win! You guessed ${result.game.answer.toUpperCase()} in ${count} ${count === 1 ? "try" : "tries"}. Start another game with /techdle.`;
    } else if (result.game.status === STATUS.LOST) {
      content = `${row}\nNo attempts left. The word was ${result.game.answer.toUpperCase()}. Start another game with /techdle.`;
    } else {
      content = `${row} (Guess ${count}/${result.game.maxAttempts})\n${attemptsLeft(result.game)} attempts left. Use /guess to guess again.`;
    }
    if (streak) content += `\n${formatStreak(streak)}`;
    await interaction.editReply({ content });
  } catch (error) {
    console.error(`Techdle /${interaction.commandName} failed:`, error.message);

    const response = {
      content:
        "Techdle could not complete this command. Please try again later.",
    };

    // Discord might also reject the error response.
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(response);
      } else {
        await interaction.reply({ ...response, ephemeral: true });
      }
    } catch (replyError) {
      console.error("Techdle error response failed:", replyError.message);
    }
  }
}

export default {
  name: "interactionCreate",
  execute: handleInteraction,
};
