# Techdle Bot

Techdle is a Discord bot game where players guess five-letter technology-related words.

## Commands

### Solo play

- `/techdle` starts a new game with a random word and six attempts. Starting another game replaces your current game.
- `/guess word:<word>` submits a guess. The bot shows green, yellow, and black feedback. Invalid and repeated guesses do not use an attempt.
- `/streak` shows your current and best solo win streak.
- `/leaderboard` shows the top 10 players in the server by best solo win streak.

### Head-to-head play

- `/challenge player:@player` invites someone to a game.
- `/accept` accepts the pending challenge.
- `/cguess word:<word>` submits a private guess in the challenge.

Both players get the same word and six attempts. The first player to solve the word wins, and the bot announces the result. If neither player solves it, the challenge is a tie.

- `/cleaderboard` shows the top 10 players in the server by head-to-head wins. Ties do not add a win.

## Setup and development

See [TECHDLE-START.md](https://github.com/CSS360-2026-Au-E/TechdleBot/blob/main/TECHDLE-START.md) for instructions to configure the bot, register slash commands, and run it in a test server.

Run the tests with:

```bash
npm test
