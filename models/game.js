import { queryDatabase } from "./database.js";

const Game = (function() {
  async function getGameInfoByID(id) {
    const res = await queryDatabase("SELECT * FROM Games WHERE game_id = $1;", [id]);
    return (res && res.rows.length) ? res.rows[0] : false;
  }

  async function addGame(maxPlayerCount, currentPlayerTurn=0) {
    const res = await queryDatabase("INSERT INTO Games(max_player_count, current_player_turn, start_datetime) VALUES ($1, $2, to_timestamp($3 / 1000.0));", [maxPlayerCount, currentPlayerTurn, Date.now()]);
    const gameID = (await queryDatabase("SELECT currval(pg_get_serial_sequence('Games', 'game_id')) from Games;")).rows[0].currval;

    return gameID;
  }

  async function updatePlayerCount(id, maxPlayerCount) {
    const res = await queryDatabase("UPDATE Users SET max_player_count = $1 WHERE game_id = $2;", [playerCount, id]);
    return res;
  }

  return {
    getGameInfoByID,
    addGame,
    updatePlayerCount,
  };
})();

export default Game;
