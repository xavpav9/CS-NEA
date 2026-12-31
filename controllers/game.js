import User from "./../models/user.js";

const TIME_BETWEEN_BOT_TURNS = 1200;
const LOSING_SCORE = 100;

class Player {
  constructor(uuid, ws, name, bot=false) {
    this.ws = ws;
    this.uuid = uuid;
    this.name = name;
    this.bot = bot; // Whether the player is a bot.
    this.userID = null; // userID from database & session
    this.index = null; // Index in game order
    this.score = 0;
    this.selectionCards = [];
    this.selectionIndices = []; // For animations
    this.cards = []; // The card types
    this.discard = []; // The discard card types (first index = bottom of pile)
    this.tricks = []; // The tricks won for a hand (up to 13)
    this.online = true; // If the player disconnects
    this.turn = false; // If it is this player's turn
    this.joined = bot; // Whether the player has joined the game yet (bots always joined)
    this.previousPlayer = null; // The player who is passing their cards to this player.
    this.readyForRedeal = true; // Whether they are ready for the cards to be redealt (not used for bots)
  }

  send(message) {
    if (this.ws) this.ws.send(message);
    else {
      // TODO: Handle commands appropriately for bots
      const [command, ...args] = message.split(" ");
    }
  }
}

class Deck {
  constructor() {
    this.cards = Deck.types.slice();
  }

  static types = [
    "1c", "2c", "3c", "4c", "5c", "6c", "7c", "8c", "9c", "10c", "jc", "qc", "kc",
    "1d", "2d", "3d", "4d", "5d", "6d", "7d", "8d", "9d", "10d", "jd", "qd", "kd",
    "1h", "2h", "3h", "4h", "5h", "6h", "7h", "8h", "9h", "10h", "jh", "qh", "kh",
    "1s", "2s", "3s", "4s", "5s", "6s", "7s", "8s", "9s", "10s", "js", "qs", "ks",
  ];

  shuffle() {
    const deckLength = this.cards.length;
    for (let i=0; i<deckLength; ++i) {
      const j = Math.floor(Math.random() * deckLength)
      const card = this.cards[i];
      const otherCard = this.cards[j];

      this.cards.splice(i, 1, otherCard);
      this.cards.splice(j, 1, card);
    }
  }

  empty() {
    this.cards = [];
  }
}

class GameLogic {
  constructor(id) {
    this.id = id;
    this.players = [];
    this.state = "idle";
    this.deck = new Deck();
    this.deck.shuffle();
    this.dealt = false;
    this.indexMappers = {}; // Each one maps card indices to distinct other ones to prevent cheating
    this.pastAnimations = []; // (playercard) Animations that have already happened (Animation backlog but not affect by reverse, and remove removes animations)
    this.newestPlayerIndex = 0; // Index of player being added next
    this.turn = 0; // Who has current turn
    this.trickNumber = 0; // Current trick number of hand
    this.handNumber = 0; // Current hand number of game
    this.startingTurn = 0; // Who started first
    this.heartsBroken = false;

    GameLogic.games[id] = this;
  }

  static games = {};

  deal() {
    // TODO: Change placeholders (2d, 2s, 3d, 3s)
    if (this.players.length !== 4) {
      this.deck.cards.splice(this.deck.cards.indexOf("2d"), 1); // 3,5,6 players
    }

    if (this.players.length > 4) {
      this.deck.cards.splice(this.deck.cards.indexOf("2s"), 1); // 5,6 players
    }

    if (this.players.length > 5) {
      this.deck.cards.splice(this.deck.cards.indexOf("3d"), 1); // 6 players
      this.deck.cards.splice(this.deck.cards.indexOf("3s"), 1);
    }

    const cards = this.deck.cards.slice();
    for (const player of this.players) {
      player.cards = cards.filter((card, inx) => inx % this.players.length === player.index);;
      player.send(`deal ${cards.length} ${player.cards.join(" ")}`);
      player.send("start");
    }

    this.deck.empty();
    this.dealt = true;
    this.setState("start");

    if (this.handNumber % this.players.length === this.players.length - 1) { // No passing cards this hand.
      this.startingTurn = this.players.indexOf(this.players.find(player => player.cards.includes("2c")));
      this.setState("main"); // Also sets pastAnimations to [].
      this.nextTurn(this.startingTurn);
      this.nextTrick(0);
      for (const player of this.players) {
        player.send("pass-cards 0");
        player.send("main");
        player.send(`turn ${this.getTurnPlayer().uuid}`);
      }

      setTimeout(() => this.playBotTurns(), 2000);
    } else {
      this.selectBotCards();
    }
  }

  playCard(player, cardType, cardInx) {
    const mappedCardInx = this.mapIndex(cardInx, player.cards.length); // Map before any cards are removed from player.

    if (player.turn && player.cards.includes(cardType)) {
      if (!this.isCardPlayable(cardType, player)) return false; // If card is not valid.
      if (GameLogic.getCardInfo(cardType).suit === "h") this.heartsBroken = true;

      this.nextTurn();
      player.cards.splice(player.cards.indexOf(cardType), 1);
      player.discard.push(cardType);

      const trickFinished = (this.turn === this.startingTurn);
      const trickWinner = this.getTrickWinner();
      const handFinished = this.players.every(p => p.cards.length === 0);

      if (trickFinished && !handFinished) {
        this.nextTurn(this.players.indexOf(trickWinner));
        this.nextTrick();
        this.startingTurn = this.players.indexOf(trickWinner);
      }

      for (const otherPlayer of this.getPlayers()) {
        if (otherPlayer === player) {
          player.send(`play-card ${player.uuid} ${cardType} ${cardInx}`);
        } else {
          otherPlayer.send(`play-card ${player.uuid} ${cardType} ${mappedCardInx}`);
        }

        if (trickFinished) {
          otherPlayer.send(`trick ${trickWinner.uuid}`);
        }

        if (!handFinished) {
          otherPlayer.send(`turn ${this.getTurnPlayer().uuid}`);
        }
      }

      if (trickFinished) {
        const trickCards = this.clearDiscards();
        trickWinner.tricks.push(trickCards);
        trickWinner.send(`current-score ${this.getScore(trickWinner.tricks.reduce((acc, trick) => acc.concat(trick), []))}`);
      }

      if (handFinished) {
        this.nextHand();

        // Calculate new scores
        const handWinners = [];
        let lowestScore = 100;
        for (const otherPlayer of this.players) {
          let score = this.getScore(otherPlayer.tricks.reduce((acc, trick) => acc.concat(trick), []));
          otherPlayer.tricks = []; // Clear tricks
          otherPlayer.discard = []; // Clear discard just in case

          if (score === 26) { // Shoot the Moon
            for (const notOtherPlayer of this.players) {
              if (otherPlayer !== notOtherPlayer) notOtherPlayer.score += 26;
            }

            while (handWinners.length) handWinners.pop();
            handWinners.push(otherPlayer);
            lowestScore = 0;
            break;
          }

          if (score === lowestScore) handWinners.push(otherPlayer);
          else if (score < lowestScore) {
            while (handWinners.length) handWinners.pop();
            handWinners.push(otherPlayer);
            lowestScore = score;
          }

          otherPlayer.score += score;
          otherPlayer.readyForRedeal = false;
        }

        // Update handwinner database statistics
        for (const otherPlayer of this.players) {
          if (otherPlayer.userID && otherPlayer.userID !== 1) {
            if (handWinners.includes(otherPlayer)) User.winHand(otherPlayer.userID);
            else User.loseHand(otherPlayer.userID);
          }
        }

        // Send hand end information
        for (const otherPlayer of this.players) {
          otherPlayer.send(`hand-end ${this.players.map(p => p.score).join(" ")}`);
        }
        this.setState("hand-end");

        // Check if there is a loser
        let highestScore = 0;
        const playersWithHighestScore = [];

        for (const otherPlayer of this.players) {
          if (otherPlayer.score > highestScore) {
            highestScore = otherPlayer.score;
            while (playersWithHighestScore.length) playersWithHighestScore.pop();
            playersWithHighestScore.push(otherPlayer);
          } else if (otherPlayer.score === highestScore) playersWithHighestScore.push(otherPlayer);
        }

        if (highestScore >= LOSING_SCORE && playersWithHighestScore.length === 1) { // There is winner (aka one loser)

          // Update gamewinner database statistics
          const gameWinners = [];
          let lowestScore = LOSING_SCORE*10000;
          for (const otherPlayer of this.players) {
            if (otherPlayer.score === lowestScore) gameWinners.push(otherPlayer);
            else if (otherPlayer.score < lowestScore) {
              while (gameWinners.length) gameWinners.pop();
              gameWinners.push(otherPlayer);
              lowestScore = otherPlayer.score;
            }
          }

          for (const otherPlayer of this.players) {
            if (otherPlayer.userID && otherPlayer.userID !== 1) {
              if (gameWinners.includes(otherPlayer)) User.winGame(otherPlayer.userID);
              else User.loseGame(otherPlayer.userID);
            }
          }

          for (const otherPlayer of this.players) {
            otherPlayer.send(`game-end`);
          }

          this.setState("game-end");
        } else { // No loser, so redeal
          this.resetCards();

          const redealCards = () => {
            if (this.getPlayers().every(p => p.readyForRedeal)) { 
              this.deal();
              this.sendBotSelectionAnimation();
            } else setTimeout(() => redealCards(), 500);
          }

          redealCards();
        }
      }
    }

    return true;
  }

  getScore(cards) {
    let score = 0;
    for (const card of cards) {
      if (GameLogic.getCardInfo(card).suit === "h") score += 1;
      else if (card === "qs") score += 13;
    }
    return score;
  }

  playBotTurns() { // Plays all bot turns until current player is not a bot.
    const bot = this.getTurnPlayer(); // A player who has left is also a bot.
    if (bot.bot) {
      setTimeout(() => {
        let cardInx = 0;
        let cardType = bot.cards[cardInx];
        let success = false;
        while (cardInx < bot.cards.length && !(success = this.playCard(bot, cardType, cardInx))) {
          cardInx++;
          cardType = bot.cards[cardInx];
        }
        if (success) this.playBotTurns();
      }, TIME_BETWEEN_BOT_TURNS);
    }
  }

  selectBotCards() {
    for (const bot of this.getBots()) {
      if (bot.selectionCards.length === 0) {
        const selectionCards = [];
        const selectionIndices = [];
        for (let i=0; i<3; ++i) {
          let cardInx, cardType;
          do {
            cardInx = Math.floor(Math.random() * bot.cards.length);
            cardType = bot.cards[cardInx];
          } while (selectionCards.includes(cardType));

          selectionCards.push(cardType);
          selectionIndices.push(cardInx);
        }
        bot.selectionCards = selectionCards;
        bot.selectionIndices = selectionIndices;
      }
    }
  }

  sendBotSelectionAnimation() {
    for (const bot of this.getBots()) {
      if (bot.selectionIndices.length === 3) {
        const mappedCardInxs = bot.selectionIndices.map(cardInx => this.mapIndex(cardInx, bot.cards.length));
        for (const otherPlayer of this.getPlayers()) {
          otherPlayer.send(`bot-selection ${bot.uuid} ${mappedCardInxs.join(" ")}`);
        }
      }
    }
  }

  resetCards() {
    this.dealt = false;
    for (const player of this.players) player.cards = [];
    this.deck = new Deck();
    this.deck.shuffle();
  }

  addPlayer(uuid, name, ws=null) {
    if (this.players.map(player => player.uuid).includes(uuid)) return false;
    else {
      const player = new Player(uuid, ws, name);
      this.players.push(player);
      return player;
    }
  }

  addBot(uuid, name) {
    if (this.players.map(player => player.uuid).includes(uuid)) return false;
    else {
      const bot = new Player(uuid, false, name, true);
      this.players.push(bot);
      return bot;
    }
  }

  getPlayers() {
    return this.players.filter(player => !player.bot);
  }

  getBots() {
    return this.players.filter(player => player.bot);
  }

  removePlayer(ws) {
    if (this.players.map(player => player.ws).includes(ws)) {
      this.players.splice(this.players.map(player => player.ws).indexOf(ws), 1);
      return true;
    } else return false;
  }

  getPlayer(identification) {
    const player = this.players.find(player => player.ws === identification || player.uuid === identification);
    return (player) ? player : false;
  }

  clearPlayerPastAnimations(player) {
    for (let i=0; i<this.pastAnimations.length;) {
      const animation = this.pastAnimations[i];
      if (animation[1] === player.uuid) {
        const animationObj = JSON.parse(animation[0]);
        this.pastAnimations.splice(i, 1);
      } else i++;
    }
  }

  removePastAnimation(id) { // Remove animation if it has been removed or reversed.
    for (let i=0; i<this.pastAnimations.length; i++) {
      const animation = this.pastAnimations[i];
      const animationObj = JSON.parse(animation[0]);
      if (animationObj.id === id) {
        this.pastAnimations.splice(i, 1);
        break;
      }
    }
  }

  getTrickWinner() {
    let trickWinner = this.players[this.startingTurn];
    let trickWinnerCard = trickWinner.discard[0];

    if (trickWinnerCard) {
      for (let i=(this.startingTurn+1)%this.players.length; i!==this.startingTurn; i=(i+1)%this.players.length) {
        const possibleWinner = this.players[i];
        const possibleWinnerCard = possibleWinner.discard[0];
        if (!possibleWinnerCard) return false;
        else if (GameLogic.isCardBigger(possibleWinnerCard, trickWinnerCard)) {
          trickWinner = possibleWinner;
          trickWinnerCard = possibleWinnerCard;
        }
      }
    } else return false;

    return trickWinner;
  }

  isCardPlayable(cardType, player) {
    const startingPlayer = this.players[this.startingTurn];
    const firstCardOfTrick = (startingPlayer.discard.length === 0);
    const firstTrickOfGame = (this.trickNumber === 0);

    const {suit} = GameLogic.getCardInfo(cardType);

    // First trick of game

    if (firstTrickOfGame) {
      if (firstCardOfTrick) return (cardType === "2c"); // Must start with 2c. 
      if (suit === "c") return true; // Always valid if a club.
      if (player.cards.map(GameLogic.getCardInfo).find(cardInfo => cardInfo.suit === "c") !== undefined) return false; // If not a club but they have clubs, it is invalid.
      if (player.cards.map(GameLogic.getCardInfo).find(cardInfo => cardInfo.suit !== "h" || !(cardInfo.suit === "s" && cardInfo.number === "q")) === undefined) return true; // They only have hearts and qs.
      if (suit === "h" || cardType === "qs") return false; // Cannot break hearts or qs on first trick.

      return true; // Else valid.
    }

    // Not first trick of game

    if (firstCardOfTrick) {
      if (player.cards.map(GameLogic.getCardInfo).find(cardInfo => cardInfo.suit !== "h") === undefined) return true; // They only have hearts.
      return (suit !== "h" || this.heartsBroken); // No hearts as first card if not broken yet.
    }
    
    const startingCard = startingPlayer.discard[0];
    const {suit: startingSuit} = GameLogic.getCardInfo(startingCard);

    if (startingSuit === suit) return true; // Always valid if same suit.
    if (player.cards.map(GameLogic.getCardInfo).find(cardInfo => cardInfo.suit === startingSuit) !== undefined) return false; // If not a same suit but they have same suit, it is invalid.

    return true; // Else valid
  }

  clearDiscards() {
    const discardCards = [];
    for (const player of this.players) {
      let cardType;
      while (cardType = player.discard.pop()) {
        discardCards.push(cardType);
      }
    }
    return discardCards;
  }

  static getGameFromPlayer(identification) {
    for (const gameID in GameLogic.games) {
      let game = GameLogic.games[gameID];
      if (game.getPlayer(identification)) return game;
    }
    return false;
  }

  static getCardInfo(cardType) {
    const priorityNum = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "j", "q", "k", "1"];

    const number = cardType.slice(0, -1);
    const suit = cardType.at(-1);
    const priority = parseInt(priorityNum.indexOf(number));

    return {number, suit, priority};
  }

  static isCardBigger(card1, card2) {
    const {priority: card1Priority, suit: card1Suit} = GameLogic.getCardInfo(card1);
    const {priority: card2Priority, suit: card2Suit} = GameLogic.getCardInfo(card2);

    return card1Suit === card2Suit && card1Priority > card2Priority;
  }

  setState(state) {
    this.pastAnimations = [];
    this.state = state;
  }

  nextTurn(turn=-1) {
    this.turn = (turn === -1) ? (this.turn + 1) % this.players.length : turn;
    this.players.forEach((player, inx) => {
      player.turn = (this.turn === inx);
    });
  }

  nextTrick(trickNumber=-1) {
    this.trickNumber = (trickNumber === -1) ? (this.trickNumber + 1) : trickNumber;
  }

  nextHand(handNumber=-1) {
    this.handNumber = (handNumber === -1) ? (this.handNumber + 1) : handNumber;
  }

  getTurnPlayer() {
    return this.players[this.turn];
  }

  mapIndex(inx, max) { // Different index mapper for different numbers of cards
    if (this.indexMappers[max]) {
      return this.indexMappers[max][inx];
    } else {
      const indexMapper = {};
      const values = [];
      for (let i=0; i<max; ++i) values.push(i);
      for (let i=0; i<max; ++i) indexMapper[i] = values.splice(Math.floor(Math.random() * values.length), 1)[0];
      this.indexMappers[max] = indexMapper;

      return indexMapper[inx];
    }
  }

  finish() { //TODO Actually make the game end;
    this.setState("game-end");

    for (const otherPlayer of this.players) {
      otherPlayer.send(`game-end`);
    }

    console.log("game ended");
  }

  delete() {
    delete GameLogic.games[this.id];
  }
}

export default GameLogic;
