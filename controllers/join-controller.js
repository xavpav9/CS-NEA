import Table from "./table.js";
import GameLogic from "./game.js";
import User from "./../models/user.js";
import GameUser from "./../models/game-user.js";
import Game from "./../models/game.js";

const TABLE_SIZE = 4;
const MAX_GAME_ID = 1_000_000_000_000;
for (let i=0; i<3; ++i) new Table(generateGameID());

function getRoot(req, res) {
  const user = req.session.user;
  const gameID = req.params["gameID"];
  const gameIDs = {};

  for (const tableID in Table.tables) {
    gameIDs[tableID] = Table.getPlayers(tableID);
  }

  if (user) res.render("join", {
    gameIDs,
    index: 0,
  });
  else res.redirect("/account");
}

async function postRoot(req, res) {
  const gameID = parseInt(req.body.gameID);
  const table = Table.tables[gameID];

  //WARN: Possible security issue:
  //Cannot match websocket to a client post request.
  //So, anybody could send a post request for a gameID at the exact correct time (before other correct users have sent theirs) and join a game they are not supposed to be in.

  if (gameID && req.session.user && table && table.ready) {
    table.playerLeftCount++;
    if (table.playerLeftCount === table.getPlayers().length) table.delete(); // Table is full.

    const userID = parseInt((req.session.userID) ? req.session.userID : 1);
    let gameInfo = await Game.getGameInfoByID(gameID);

    if (!gameInfo) return;

    const existingGameUsers = await GameUser.getGameUsersInfoByGameID(gameID);

    await GameUser.addGameUser(userID, gameID, existingGameUsers.length);
    console.log(`User '${req.session.user}' (${(userID !== 1) ? "" : "not "}signed in) connected to gameID ${gameID}.`);


    req.session.gameID = gameID;
    res.cookie("uuid", "");
    res.redirect(`/play/${gameID}`);
  } else {
    res.redirect("/account");
  }
}

function generateGameID() {
  let gameID;
  const currentGameIDs = Object.keys(Table.tables).concat(Object.keys(GameLogic.games)).map(num => parseInt(num)); // TODO: Get this information from the database when fully set up (for past games).
  do {
   gameID = Math.floor(Math.random() * MAX_GAME_ID);
  } while (currentGameIDs.includes(gameID));

  return gameID;
}

const websockets = [];

async function sendTable(table) {
  table.ready = true;

  // Add game to database and GameLogics.games
  await Game.addGame(table.id, TABLE_SIZE);
  const game = new GameLogic(table.id);

  // Set up bots
  if (table.players.length !== table.getPlayers().length) {
    let playerLocation = 0;
    for (const bot of table.getBots()) {
      const newBot = game.addBot(bot.uuid, bot.name);

      await GameUser.addGameUser(1, game.id, playerLocation);
      newBot.index = game.newestPlayerIndex;
      game.newestPlayerIndex++;
      playerLocation++;
    }
  }

  // Delete and replace table
  const newTable = new Table(generateGameID());
  for (const otherWs of websockets) {
    otherWs.send(`delete ${table.id}`);
    otherWs.send(`new ${newTable.id}`);
  }

  // Send user to play webpage
  for (const player of table.getPlayers()) {
    player.send(`play ${table.id}`);
  }
}

function handleJoin(ws) {
  ws.send("connected");
  websockets.push(ws);

  ws.on("message", data => {
    let gameID, table, name;

    const message = data.toString();
    const [command, ...args] = message.split(" ");

    // console.log(command, args);
    switch (command) {
      case "bot":
        gameID = parseInt(args[0]);
        table = Table.tables[gameID];

        if (table) {
          const bot = table.addBot("IAMBOT");

          if (table.players.length === TABLE_SIZE) {
            sendTable(table);
          } else {
            for (const otherWs of websockets) {
              otherWs.send(`otherjoin ${gameID} ${bot.uuid} ${bot.name}`);
            }
          }
        }
        break;
      case "table":
        gameID = parseInt(args[0]);
        name = args[1];
        table = Table.tables[gameID] || new Table(gameID);

        if (gameID && name && !table.getPlayer(ws)) {
          const newPlayer = table.addPlayer(ws, name);

          // Remove player from other tables
          for (const otherTable of Object.values(Table.tables)) {
            if (otherTable !== table) {
              const player = otherTable.getPlayer(ws);
              if (otherTable.removePlayer(ws)) {
                ws.send(`remove ${otherTable.id}`);

                const onlyBots = (otherTable.getPlayers().length === 0); // remove bots if table is only bots
                const bots = otherTable.getBots();
                for (const otherWs of websockets) {
                  if (onlyBots) {
                    for (const bot of bots) {
                      for (const otherWs of websockets) otherWs.send(`otherremove ${otherTable.id} ${bot.uuid}`);
                      otherTable.players.splice(otherTable.players.indexOf(bot), 1);
                    }
                  }

                  if (otherWs !== ws) otherWs.send(`otherremove ${otherTable.id} ${player.uuid}`);
                }
                for (const bot of bots) table.removeBot(bot.uuid);
                break;
              }
            }
          }

          if (table.players.length === TABLE_SIZE) {
            sendTable(table);
          } else {
            ws.send(`join ${gameID} ${newPlayer.uuid}`);
            for (const otherWs of websockets) {
              if (otherWs !== ws) otherWs.send(`otherjoin ${gameID} ${newPlayer.uuid} ${newPlayer.name}`);
            }
          }
        }
        break;
    }
  });

  ws.on("close", () => {
    for (const table of Object.values(Table.tables)) {
      const player = table.getPlayer(ws);
      if (!table.ready && table.removePlayer(ws)) {
        const onlyBots = (table.getPlayers().length === 0); // remove bots if table is only bots
        const bots = table.getBots();
        for (const otherWs of websockets) {
          if (onlyBots) {
            for (const bot of bots) {
              for (const otherWs of websockets) otherWs.send(`otherremove ${table.id} ${bot.uuid}`);
              table.players.splice(table.players.indexOf(bot), 1);
            }
          }

          if (otherWs !== ws) otherWs.send(`otherremove ${table.id} ${player.uuid}`);
        }
        for (const bot of bots) table.removeBot(bot.uuid);
        break;
      }
    }

    websockets.splice(websockets.indexOf(ws), 1);
  });
}

export { getRoot, postRoot, handleJoin };
