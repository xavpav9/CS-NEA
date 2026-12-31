import GameLogic from "./game.js";
import Game from "./../models/game.js";
import User from "./../models/user.js";
import GameUser from "./../models/game-user.js";

// TODO:
//  - Fix issues regarding players rejoining games after joining new games, or joining running games that they are not a part of or even just joining a game which does not exist.
//  - Sometimes, a player is not dealt any cards (serverside) ?

async function get(req, res) {
  const gameID = req.params.gameID;
  const name = req.session.user;
  const userID = req.session.userID;
  let uuid = req.cookies.uuid;

  req.session.gameID = gameID;

  if (uuid.length) { // TODO: Breaks if you reload before a deal.
    const game = GameLogic.games[gameID];
    if (!game) res.redirect("/join");

    const player = game.getPlayer(uuid);
    if (!player) res.redirect("/join");

    player.online = true;
  } else if (gameID && name) {
    uuid = crypto.randomUUID();
    res.cookie("uuid", uuid);

    const game = GameLogic.games[gameID];

    if (!game) res.redirect("/join");

    const gameInfo = await Game.getGameInfoByID(gameID);
    const maxPlayerCount = gameInfo.max_player_count;
    if (!gameInfo || game.players.length >= maxPlayerCount) res.redirect("/join");

    const newPlayer = game.addPlayer(uuid, name, null);
    newPlayer.userID = userID;
  }

  res.render("play", {
    gameID,
  });
}

function handleGame(ws) {
  ws.send("connected");

  ws.on("message", async data => {
    let game;
    const message = data.toString();
    const [command, ...args] = message.split(" ");

    // console.log(command, args);
    switch (command) {
      case "refresh":
        game = GameLogic.getGameFromPlayer(ws);
        
        if (game) {
          const player = game.getPlayer(ws);

          player.selectionCards = [];
          player.selectionIndices = [];
          game.clearPlayerPastAnimations(player);

          for (const otherPlayer of game.getPlayers()) {
            if (otherPlayer !== player) {
              otherPlayer.send(`player-leave ${player.uuid}`);
            }
          }
        }
        // Then carry on to game
      case "game":
        const gameID = parseInt(args[0]);
        const name = args[1];
        const uuid = args[2];
        game = GameLogic.games[gameID];

        if (game && gameID && name && uuid) {
          const gameInfo = await Game.getGameInfoByID(gameID);
          const newPlayer = game.getPlayer(uuid);

          if (!newPlayer) break; // If so, something has gone wrong!

          newPlayer.joined = true;
          newPlayer.online = true;
          newPlayer.bot = false;

          if (newPlayer && gameInfo && game) {
            const playerReload = Boolean(newPlayer.ws); // Whether the player has reloaded the page or pressed refresh button.
            newPlayer.ws = ws;

            newPlayer.send(`score ${newPlayer.score}`);
            
            if (!playerReload) {
              newPlayer.index = game.newestPlayerIndex;
              game.newestPlayerIndex++;
            }

            const playerBefores = [];
            for (const otherPlayer of game.players.sort((a, b) => a.index - b.index)) {
              if (otherPlayer.joined && otherPlayer !== newPlayer) {
                // Send newPlayer.ws player order information
                if (otherPlayer.index < newPlayer.index) playerBefores.push(otherPlayer); // These need to be sent in reverse order (player-before adds player to start, so first needs to be sent last).
                else ws.send(`player-after ${otherPlayer.uuid} ${otherPlayer.name} ${otherPlayer.score}`);

                // If newPlayer is new (not a reload) send otherPlayer.ws player order information
                if (!playerReload) otherPlayer.send(`player-after ${newPlayer.uuid} ${newPlayer.name} ${otherPlayer.score}`);
              }
            }

            playerBefores.reverse();
            for (const otherPlayer of playerBefores) {
                ws.send(`player-before ${otherPlayer.uuid} ${otherPlayer.name} ${otherPlayer.score}`);
            }

            const maxPlayerCount = gameInfo.max_player_count;
            if (!game.dealt && game.players.every(player => player.joined)) {
              for (const player of game.players) {
                if (player.userID && player.userID !== 1) {
                  User.startGame(player.userID);
                }
              }

              game.nextHand(0);
              game.deal();
            } else if (["start", "main"].includes(game.state)) {
              // Player already in running game, so send them the correct details to get back into the game.
              const numsOfCards = game.players.map(player => player.cards.length);

              ws.send(game.state);
              ws.send(`refresh-cards ${game.players.length} ${numsOfCards.join(" ")}${(newPlayer.cards.length) ? " " + newPlayer.cards.join(" ") : ""}`);
              for (const player of game.players) {
                if (player.discard.length) {
                  ws.send(`refresh-discard ${player.uuid} ${player.discard.join(" ")}`);
                }

                for (const trick of player.tricks) {
                  ws.send(`refresh-trick ${player.uuid} ${trick.join(" ")}`);
                }
              }

              if (game.state === "main") newPlayer.send(`turn ${game.getTurnPlayer().uuid}`);
            }

            ws.send(game.state);
            ws.send(`animation-backlog ${JSON.stringify(game.pastAnimations)}`);
            if (game.dealt && game.state === "start") game.sendBotSelectionAnimation(); // Must send after animation-backlog, otherwise it gets cleared. // TODO: Do not need to resend to all players.
          }
        }
        break;
      case "selection":
        game = GameLogic.getGameFromPlayer(ws);
        if (game) {
          game.getPlayer(ws).selectionCards = args.slice(0, 3);
          game.getPlayer(ws).selectionIndices = args.slice(3, 6).map(val => parseInt(val));

          if (game.state === "start" && game.players.every(player => player.selectionCards.length === 3)) {
            const allSelectionIndices = [];
            for (const player of game.players) {
              allSelectionIndices.push(...player.selectionIndices);
            }

            // Update cards serverside
            let rawPassCardsDirection = game.handNumber % game.players.length;
            let passCardsDirection;
            if (rawPassCardsDirection === 0) passCardsDirection = 1; // Pass right
            else if (rawPassCardsDirection === game.players.length - 1) passCardsDirection = 0; // No passing
            else passCardsDirection = game.players.length-rawPassCardsDirection; // Pass this much left.

            for (const player of game.players) {
              let previousPlayerIndex = (player.index + passCardsDirection) % game.players.length;
              player.previousPlayer = game.players.find(p => p.index === previousPlayerIndex);

              let cardToChangeToInx = 0; // Inx of the card that the current card is to be changed to
              for (let j = 0; j<player.cards.length; ++j) {
                if (player.selectionCards.includes(player.cards[j])) {
                  player.cards.splice(j, 1, player.previousPlayer.selectionCards[cardToChangeToInx]);
                  cardToChangeToInx++;
                }
              }
            }

            // Update game serverside
            game.startingTurn = game.players.indexOf(game.players.find(player => player.cards.includes("2c")));
            game.setState("main"); // Also sets pastAnimations to [].
            game.nextTurn(game.startingTurn);
            game.nextTrick(0);


            // Update cards clientside
            let i = 0;
            for (const player of game.players) {
              // Map other player indices with indexMapper
              const currentAllSelectionIndices = allSelectionIndices.map((num, inx) => {
                if (inx < i * 3 || inx >= (i + 1) * 3) {
                  return game.mapIndex(num, game.getPlayer(ws).cards.length); // Not current player indices, so send the mapped ones.
                } else {
                  return num; // Indices for current player, so send the actual indices.
                }
              });

              player.send(`pass-cards ${passCardsDirection} ${player.previousPlayer.selectionCards.join(' ')} ${currentAllSelectionIndices.join(' ')}`);
              player.send("main");
              player.send(`turn ${game.getTurnPlayer().uuid}`);

              ++i;
            }

            // Clear selection cards/indices
            for (const player of game.players) {
              player.selectionCards = [];
              player.selectionIndices = [];
            }

            setTimeout(() => game.playBotTurns(), 2000);
          }
        }
        break;
      case "card-animation":
        game = GameLogic.getGameFromPlayer(ws);
        if (game) {
          const animationJSON = args[0];
          const playerUUID = args[1];
          const mappedCardInx = game.mapIndex(args[2], game.getPlayer(ws).cards.length);

          game.pastAnimations.push([animationJSON, playerUUID, mappedCardInx]);

          for (const otherPlayer of game.getPlayers()) {
            if (otherPlayer.ws !== ws) {
              otherPlayer.send(`card-animation ${animationJSON} ${playerUUID} ${mappedCardInx}`);
            }
          }
        }
        break;
      case "card-animation-reverse":
        game = GameLogic.getGameFromPlayer(ws);
        if (game) {
          const animationID = parseInt(args[0]);
          const player = game.getPlayer(ws);
          for (const otherPlayer of game.getPlayers()) {
            if (otherPlayer !== player) {
              otherPlayer.send(`card-animation-reverse ${animationID}`);
            }
          }
        }
        break;
      case "card-animation-remove":
        game = GameLogic.getGameFromPlayer(ws);
        if (game) {
          const animationID = parseInt(args[0]);
          const player = game.getPlayer(ws);
          game.removePastAnimation(animationID);
          for (const otherPlayer of game.getPlayers()) {
            if (otherPlayer !== player) {
              otherPlayer.send(`card-animation-remove ${animationID}`);
            }
          }
        }
        break;
      case "main":
        game = GameLogic.getGameFromPlayer(ws);

        if (game) {
          const player = game.getPlayer(ws);
          const cardType = args[0];
          const cardInx = args[1];

          const success = game.playCard(player, cardType, cardInx);

          if (success) game.playBotTurns(); 
        }
        break;
      case "ready-for-redeal":
        game = GameLogic.getGameFromPlayer(ws);

        if (game) {
          const player = game.getPlayer(ws);
          player.readyForRedeal = true;
        }
        break;
    }
  });

  ws.on("close", () => {
    const game = GameLogic.getGameFromPlayer(ws);
    if (game) {
      const player = game.getPlayer(ws);

      player.selectionCards = [];
      player.selectionIndices = [];
      player.online = false;
      player.bot = true; // They are now a bot!
      game.clearPlayerPastAnimations(player);

      for (const otherPlayer of game.getPlayers()) {
        if (otherPlayer !== player) {
          otherPlayer.send(`player-leave ${player.uuid}`);
        }
      }

      if (game.getPlayers().length === 0) game.finish(); // No players left
      else {
        if (game.state === "main") game.playBotTurns();
        else if (game.state === "start") {
          game.selectBotCards();
          game.sendBotSelectionAnimation();
        }
      }
    }

  });

}

export {get, handleGame};
