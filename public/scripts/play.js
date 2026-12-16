import Game from "./game.js";
import {rp} from "./ui.js";
import {Card} from "./objects.js";

// TODO:
//  - When hovering at bottom of card, it jitters.
//  - Sometimes, a card is not loaded properly (rendered at the origin, but not in anyone's hand) and can cause the game to break. It seems that two players are affected by this, and in a 3 player game, show that the card numbers are 17, 16 and 18?
//  - Add validation to every argument received over the websocket.
//  - Allow user to adjust rendering parameters for their own client.
//  - FIX ALL ANIMATION INCONSISTENCIES ACROSS CLIENTS.

const canvas = document.querySelector("#c");
const game = new Game(canvas, 4);

const websocket = new WebSocket("ws://127.0.0.1:8080/play"); // localhost

const DomHandler = (function() {
  const sendCardsBtn = document.querySelector("#send-cards");
  const sortCardsBtn = document.querySelector("#sort-cards");
  const playCardBtn = document.querySelector("#play-card");
  const refreshCanvasBtn = document.querySelector("#refresh-canvas");
  const scoresDiv = document.querySelector("#scores");
  const currentScorePara = document.querySelector("#current-score");
  hideSendCardsBtn();
  hidePlayCardBtn();

  function hideSendCardsBtn() {
    sendCardsBtn.style.display = "none";
  }
  
  function hidePlayCardBtn() {
    playCardBtn.style.display = "none";
  }

  function showSendCardsBtn() {
    sendCardsBtn.style.display = "inline-block";
  }

  function addPlayer(side, uuid, name, score) {
    const scoreDiv = document.createElement("div");
    const namePara = document.createElement("p");
    const scorePara = document.createElement("p");

    scoreDiv.dataset.uuid = uuid;

    namePara.textContent = name;
    namePara.classList.add("name");

    scorePara.textContent = score;
    scorePara.classList.add("score");

    scoreDiv.appendChild(namePara);
    scoreDiv.appendChild(scorePara);

    if (side === "back") scoresDiv.appendChild(scoreDiv);
    else scoresDiv.insertBefore(scoreDiv, scoresDiv.children[0]);
  }

  function setScore(uuid, score) {
    const scoreDiv = [...scoresDiv.children].find(scoreDiv => scoreDiv.dataset.uuid === uuid);
    if (scoreDiv) {
      scoreDiv.querySelector(".score").textContent = score;
    }
  }

  function setCurrentScore(score) {
    currentScorePara.textContent = score;
  }

  function clearPlayers() {
    [...scoresDiv.children].forEach(scoreDiv => scoreDiv.remove());
  }

  return {
    hideSendCardsBtn,
    hidePlayCardBtn,
    showSendCardsBtn,

    addPlayer,
    setScore,
    setCurrentScore,
    clearPlayers,
  };
})();

const WebsocketHandler = (function() {
  const sendCardsBtn = document.querySelector("#send-cards");
  const sortCardsBtn = document.querySelector("#sort-cards");
  const playCardBtn = document.querySelector("#play-card");
  const refreshCanvasBtn = document.querySelector("#refresh-canvas");
  const zoomInBtn = document.querySelector("#zoom-in");
  const zoomOutBtn = document.querySelector("#zoom-out");

  let name = document.cookie.split(";").map(cookie => cookie.trim().split("=")).find(keyVal => keyVal[0] === "user")[1];
  let uuid = document.cookie.split(";").map(cookie => cookie.trim().split("=")).find(keyVal => keyVal[0] === "uuid")[1];
  let score = 0;
  let connected = false;
  let refreshing = false;

  sendCardsBtn.addEventListener("click", evt => {
    const selection = game.getCardSelection();
    const mainPlayer = game.getMainPlayer();
    if (selection.length === 3 && game.state === "start" && !mainPlayer.sorting && !mainPlayer.passingSelection && game.dealt) {
      game.setState("idle");

      const cardTypes = selection.map(card => card.type).join(" ");
      let cardIndices = mainPlayer.cards.map((card, inx) => (cardTypes.includes(card.type)) ? inx : -1).filter(val => val !== -1).join(" ");
      websocket.send(`selection ${cardTypes} ${cardIndices}`);
      mainPlayer.passingSelection = true;
    }
  });

  playCardBtn.addEventListener("click", evt => {
    const card = game.getSelectedCard();
    const mainPlayer = game.getMainPlayer();

    if (card && mainPlayer.cards.includes(card)) {
      const cardInx = mainPlayer.cards.indexOf(card);
      websocket.send(`main ${card.type} ${cardInx}`);
    }
  });

  sortCardsBtn.addEventListener("click", evt => {
    game.sortMainPlayerCards();
  });

  refreshCanvasBtn.addEventListener("click", evt => {
    if (game.dealt && !refreshing) {
      refreshing = true; // Allows for refresh button to be idempotent. Resets after a refresh-cards command.
      const mainPlayer = game.getMainPlayer();
      game.clearScene();

      DomHandler.clearPlayers();
      game.addPlayer("back", true, uuid, name);
      DomHandler.addPlayer("back", uuid, name, score);

      mainPlayer.passingSelection = false;
      mainPlayer.sorting = false;

      game.createPickupPile();
      game.createTable();
      game.createSkybox();
      websocket.send(`refresh ${canvas.dataset.gameid} ${name} ${uuid}`);
    }
  });

  zoomInBtn.addEventListener("click", () => game.zoomIn());
  zoomOutBtn.addEventListener("click", () => game.zoomOut());

  websocket.addEventListener("open", () => {
    connected = true;
    websocket.send("play");
    console.log("Connected to server.");
    websocket.send(`game ${canvas.dataset.gameid} ${name} ${uuid}`);
    game.addPlayer("back", true, uuid, name);
    DomHandler.addPlayer("back", uuid, name, score);

    websocket.addEventListener("message", evt => {
      let otherPlayerUUID, otherPlayerName, otherPlayerScore, animationJSON, cardInx, cardInxs, animationID, cardType, cardTypes, mainPlayer, player, cardIndices, botUUID, bot, animations, currentScore;
      const [command, ...args] = evt.data.split(" ");

      console.log(command, args);
      switch (command) {
        case "connected":
          break;
        case "score":
          score = parseInt(args[0]);
          DomHandler.setScore(uuid, score);
          break;
        case "current-score":
          currentScore = parseInt(args[0]);
          DomHandler.setCurrentScore(currentScore);
          break;
        case "deal":
          const sizeOfDeck = parseInt(args[0]);
          cardTypes = args.slice(1);

          game.resizeDeck(sizeOfDeck);
          game.setMainPlayerCards(cardTypes);
          const dealCard = () => {
            if (game.pickupPile.cards.every(card => card.model.ready)) {
              setTimeout(() => game.deal(), 500); // Deal 500ms after models load
            } else {
              setTimeout(() => dealCard(), 50);
            }
          };
          dealCard();
          break;
        case "start":
          DomHandler.showSendCardsBtn();
          game.setState("start");
          break;
        case "main":
          game.setState("main");
          break;
        case "idle":
          game.setState("idle");
          break;
        case "pass-cards":
          // args = 3 cards being passed to player, then all the player card indices for animation
          const direction = parseInt(args[0]);
          if (direction !== 0) { // direction===0 means no pass-cards
            cardTypes = args.slice(1, 4);
            cardIndices = args.slice(4).map(num => parseInt(num));
          
            game.clearAllAnimations();
            game.passCardSelection(direction, cardTypes, cardIndices).then(() => {
              setTimeout(() => game.getMainPlayer().passingSelection = false, rp.PASSCARD_ANIMATION_TIME + 200);
            });
          }
          break;
        case "player-before":
          otherPlayerUUID = args[0];
          otherPlayerName = args[1];
          otherPlayerScore = args[2];
          game.addPlayer("front", false, otherPlayerUUID, otherPlayerName, otherPlayerScore);
          DomHandler.addPlayer("front", otherPlayerUUID, otherPlayerName, otherPlayerScore);
          break;
        case "player-after":
          otherPlayerUUID = args[0];
          otherPlayerName = args[1];
          otherPlayerScore = args[2];
          game.addPlayer("back", false, otherPlayerUUID, otherPlayerName, otherPlayerScore);
          DomHandler.addPlayer("back", otherPlayerUUID, otherPlayerName, otherPlayerScore);
          break;
        case "turn":
          otherPlayerUUID = args[0];

          game.setPlayerTurns(otherPlayerUUID);
          break;
        case "play-card":
          otherPlayerUUID = args[0];
          cardType = args[1];
          cardInx = parseInt(args[2]);

          mainPlayer = game.getMainPlayer();
          if (mainPlayer.uuid === otherPlayerUUID) {
            const card = mainPlayer.cards.find(card => card.type === cardType);

            mainPlayer.playCard(card);
          } else {
            const player = game.players.find(p => p.uuid === otherPlayerUUID);
            const card = player.cards[cardInx];
            const playCard = (card) => {
              if (card && !mainPlayer.passingSelection && game.dealt) {
                card.changeType(cardType);

                for (const card of player.cards) {
                  // When playing a card, it messes with the card sender's animation, so just clear animations.
                  card.setAnimation(null, true, false);
                }

                player.playCard(player.cards[cardInx]);
              } else setTimeout(() => playCard(player.cards[cardInx]), 50);
            }
            playCard(card);
          }
          break;
        case "trick":
          otherPlayerUUID = args[0];

          player = game.getPlayer(otherPlayerUUID);
          setTimeout(() => game.moveDiscardsToTrick(player), rp.PLAY_ANIMATION_TIME + 250);
          break;
        case "bot-selection":
          botUUID = args[0];
          cardInxs = args.slice(1, 4).map(val => parseInt(val));

          bot = game.getPlayer(botUUID);
          animations = cardInxs.map(() => game.makeCardStartAnimation());

          if (game.dealt) {
            for (let i=0; i<cardInxs.length; ++i) {
              game.setCardAnimation(animations[i], botUUID, cardInxs[i]);
            }
          } else {
            for (let i=0; i<cardInxs.length; ++i) {
              game.animationBacklog.push(["normal", JSON.stringify(animations[i]), botUUID, cardInxs[i]]);
            }
          }
          break;
        case "card-animation":
          animationJSON = args.slice(0, -2).join(" ");
          otherPlayerUUID = args[1];
          cardInx = parseInt(args[2]);

          if (game.dealt) {
            game.setCardAnimation(JSON.parse(animationJSON), otherPlayerUUID, cardInx);
          } else {
            game.animationBacklog.push(["normal", animationJSON, otherPlayerUUID, cardInx]);
          }
          break;
        case "card-animation-reverse":
          animationID = parseInt(args[0]);

          if (game.dealt) {
            game.reverseCardAnimation(animationID);
          } else {
            game.animationBacklog.push(["reverse", animationID]);
          }
          break;
        case "card-animation-remove":
          animationID = parseInt(args[0]);

          if (game.dealt) {
            game.removeCardAnimation(animationID);
          } else {
            game.animationBacklog.push(["remove", animationID]);
          }
          break;
        case "animation-backlog":
          game.animationBacklog = JSON.parse(args.slice().join(" ")).map(arr => ["normal", ...arr]);
          break;
        case "player-leave":
          otherPlayerUUID = args[0];
          const otherPlayer = game.players.find(player => player.uuid === otherPlayerUUID);
          if (otherPlayer) {
            for (const card of otherPlayer.cards) {
              card.setAnimation(null, true, false);
            }
          }
          break;
        case "refresh-cards":
          const numOfPlayers = parseInt(args[0]);
          const playerCardCounts = args.slice(1, numOfPlayers+1);
          cardTypes = args.slice(numOfPlayers+1);

          game.pickupPile.empty();
          game.dealt = true;

          // Set main player cards
          mainPlayer = game.getMainPlayer();
          if (mainPlayer) {
            for (const cardType of cardTypes) {
              game.addPlayerCard(mainPlayer, cardType);
            }
          }

          // Fill other player cards with blanks
          for (let i=0; i<numOfPlayers; ++i) {
            const player = game.players[i];
            if (player && !player.mainPlayer) {
              for (let j=0; j<playerCardCounts[i]; ++j) game.addPlayerCard(player, "blank");
            }
          }

          // Sort out animation backlog.
          const clearAnimationBacklogAfterReload = () => {
            if (mainPlayer.cards.every(card => card.model.ready)) {
              game.clearAnimationBacklog();
            } else {
              setTimeout(() => clearAnimationBacklogAfterReload(), 50);
            }
          };
          setTimeout(() => clearAnimationBacklogAfterReload(), 500);

          refreshing = false;
          break;
        case "refresh-discard":
          otherPlayerUUID = args[0];
          cardTypes = args.slice(1);

          player = game.getPlayer(otherPlayerUUID);

          // Add new discard cards
          for (const cardType of cardTypes) {
            game.addPlayerDiscardCard(player, cardType);
          }
          break;
        case "refresh-trick":
          otherPlayerUUID = args[0];
          cardTypes = args.slice(1);

          player = game.getPlayer(otherPlayerUUID);
          game.addTrick(player, cardTypes);
          break;
        case "hand-end":
          const scores = args.slice();
          game.setState("hand-end");
          DomHandler.setCurrentScore(0);
          game.setPlayerTurns(null);

          setTimeout(() => {
            game.updateScores(scores);
            for (const player of game.players) DomHandler.setScore(player.uuid, player.score);

            game.removeCards();
            game.removeTricks();
            game.createPickupPile(true);

            websocket.send("ready-for-redeal");
          }, rp.PLAY_ANIMATION_TIME + rp.DISCARDTOTRICK_ANIMATION_TIME + 500);
          break;
        case "game-end":
          game.setState("game-end");
          DomHandler.setCurrentScore(0);
          game.players.forEach(player => player.turn = false);
          break;
      }
    });
  });

  function sendCardAnimation(animation, card, reverse=false, remove=false) {
    if (animation && ["up", "upstick"].includes(animation.type) && card.player) {
      if (reverse) {
        websocket.send(`card-animation-reverse ${animation.id}`);
      } else if (remove) {
        websocket.send(`card-animation-remove ${animation.id}`);
      } else {
        const animationJSON = JSON.stringify(animation);
        websocket.send(`card-animation ${animationJSON} ${card.player.uuid} ${card.player.cards.indexOf(card)}`);
      }
    }
  }

  return {
    sendCardAnimation,
  };
})();

export { WebsocketHandler };
