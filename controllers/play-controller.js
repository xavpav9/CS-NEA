import GameLogic from "./game.js";
import Game from "./../models/game.js";

// TODO:
//  - Allow bots to create and send animations (copy animation code from frontend)
//  - Allow bots to play cards on their turn (e.g. if 3 bots 1 player, after the player turn, all 3 bots play off of that happening)
//
//  - Fix issues regarding players rejoining games after joining new games.

async function get(req, res) {
  const gameID = req.params.gameID;
  const name = req.session.user;
  const userID = req.session.userID;
  let uuid = req.cookies.uuid;

  req.session.gameID = gameID;

  // TODO: If game is full (check database), redirect player elsewhere.


  if (uuid.length) { // TODO: Breaks if you reload before a deal.
    const game = GameLogic.games[gameID];
    if (game) {
      const player = game.getPlayer(uuid);
      if (player) player.online = true;
    }
  } else if (gameID && name) {
    uuid = crypto.randomUUID();
    res.cookie("uuid", uuid);

    const game = GameLogic.games[gameID] || new GameLogic(gameID);
    const gameInfo = await Game.getGameInfoByID(gameID);
    const maxPlayerCount = gameInfo.max_player_count;

    if (gameInfo && game.players.length < maxPlayerCount) {
      const newPlayer = game.addPlayer(uuid, name, null);
      // TODO: Add player to database.
    }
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

        if (gameID && name && uuid) {
          game = GameLogic.games[gameID];
          const gameInfo = await Game.getGameInfoByID(gameID);
          const newPlayer = game.getPlayer(uuid);

          if (!newPlayer) break; // TODO: If so, something has gone wrong.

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
              game.nextHand(0);
              game.deal();
              game.selectBotCards();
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

            ws.send(`animation-backlog ${JSON.stringify(game.pastAnimations)}`);
            if (game.dealt && game.state === "start") game.sendBotSelectionAnimation(); // Must send after animation-backlog, otherwise it gets cleared.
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
            if (rawPassCardsDirection === 0) passCardsDirection = 1; // Pass left
            else if (rawPassCardsDirection === game.players.length - 1) passCardsDirection = 0;
            else passCardsDirection = game.players.length-rawPassCardsDirection; // Pass this much right.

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
        // TODO: Main game logic
        game = GameLogic.getGameFromPlayer(ws);

        if (game) {
          const player = game.getPlayer(ws);
          const cardType = args[0];
          const cardInx = args[1];

          const mappedCardInx = game.mapIndex(cardInx, player.cards.length); // Map before any cards are removed from player.
          
          if (player.turn && player.cards.includes(cardType)) {
            if (!game.isCardPlayable(cardType, player)) break; // If card is not valid.
            if (GameLogic.getCardInfo(cardType).suit === "h") game.heartsBroken = true;

            game.nextTurn();
            player.cards.splice(player.cards.indexOf(cardType), 1);
            player.discard.push(cardType);

            const trickFinished = (game.turn === game.startingTurn);
            const trickWinner = game.getTrickWinner();
            const handFinished = game.players.every(p => p.cards.length === 0);

            if (trickFinished && !handFinished) {
              game.nextTurn(game.players.indexOf(trickWinner));
              game.nextTrick();
              game.startingTurn = game.players.indexOf(trickWinner);
            }

            for (const otherPlayer of game.getPlayers()) {
              if (otherPlayer === player) {
                ws.send(`play-card ${player.uuid} ${cardType} ${cardInx}`);
              } else {
                otherPlayer.send(`play-card ${player.uuid} ${cardType} ${mappedCardInx}`);
              }

              if (trickFinished) {
                otherPlayer.send(`trick ${trickWinner.uuid}`);
              }

              if (!handFinished) {
                otherPlayer.send(`turn ${game.getTurnPlayer().uuid}`);
              }
            }

            if (trickFinished) {
              const trickCards = game.clearDiscards();
              trickWinner.tricks.push(trickCards);
            }

            if (handFinished) {
              // TODO: Manage hand end (including if there is a winner)
              game.nextHand();
              
              // Calculate new scores
              for (const otherPlayer of game.players) {
                let score = 0;
                for (const card of otherPlayer.tricks.reduce((acc, trick) => acc.concat(trick), [])) {
                  if (GameLogic.getCardInfo(card).suit === "h") score += 1;
                  else if (card === "qs") score += 13;
                }
                otherPlayer.tricks = []; // Clear tricks
                otherPlayer.discard = []; // Clear discard just in case

                if (score === 26) { // Shoot the Moon
                  for (const notOtherPlayer of game.players) {
                    if (otherPlayer !== notOtherPlayer) notOtherPlayer.score += 26;
                  }
                  break;
                }

                otherPlayer.score += score;
              }

              // Send hand end information
              for (const otherPlayer of game.players) {
                otherPlayer.send(`hand-end ${game.players.map(p => p.score).join(" ")}`);
                game.resetCards();
              }
              game.setState("end");

              setTimeout(() => {
                game.deal();
              }, 10000); // TODO: Wait until every player is ready instead
            }
          }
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
      player.bot = true;
      game.clearPlayerPastAnimations(player);

      for (const otherPlayer of game.getPlayers()) {
        if (otherPlayer !== player) {
          otherPlayer.send(`player-leave ${player.uuid}`);
        }
      }
    }

  });

}

export {get, handleGame};
