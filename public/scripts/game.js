import Scene from "./ui.js";
import {rp} from "./ui.js";
import {Model, Card, Player, Pickup, Trick, Animation, Table, Skybox} from "./objects.js";

class Deck {
  constructor(scene) {
    this.scene = scene;
    this.cards = Deck.types.map(type => new Card(this.scene, "blank"));
  }

  static types = [
    "1c", "2c", "3c", "4c", "5c", "6c", "7c", "8c", "9c", "10c", "jc", "qc", "kc",
    "1d", "2d", "3d", "4d", "5d", "6d", "7d", "8d", "9d", "10d", "jd", "qd", "kd",
    "1h", "2h", "3h", "4h", "5h", "6h", "7h", "8h", "9h", "10h", "jh", "qh", "kh",
    "1s", "2s", "3s", "4s", "5s", "6s", "7s", "8s", "9s", "10s", "js", "qs", "ks",
  ];

  setPlayerCards(playerIndex, numOfPlayers, newCards) {
    // Set the textures on the cards the player is about to receive.
    // Note: Top card is at index -1.
    let currentCardInx = 0;
    for (let i=this.cards.length; i>0; --i) {
      if ((this.cards.length - i) % numOfPlayers === playerIndex && newCards[currentCardInx]) {
        const card = this.cards[i-1];
        card.changeType(newCards[currentCardInx]);
        currentCardInx++;
      }
    }
  }

  resize(size) {
    while (this.cards.length > size) {
      const card = this.cards.pop();
      
      if (card.doc) card.doc.removeCard(card, false);
      else this.scene.removeDocCard(card, false);
    }
  }

  empty() {
    this.cards = [];
  }
}

class Game {
  constructor(canvas) {
    this.scene = new Scene(canvas, this);
    this.state = "idle";
    this.deck = new Deck(this.scene);
    this.dealt = false;
    this.justDealt = false;
    this.selection = [];
    this.selectedCard = null;
    this.animationBacklog = [];

    this.createPickupPile();
    this.createTable();
    this.createSkybox();
    this.players = [];
    this.scene.render();
  }

  clearScene() {
    while (this.players.length) {
      const player = this.players.shift();

      while (player.cards.length) {
        player.removeCard(player.cards[0], false);
      }

      this.scene.removePlayer(player); // MainPlayer should be readded by whatever called this function
    }

    this.removeCards(); // Clear up any other cards (including hopefully any glitchy ones)
    this.removeTricks();
    this.removeDiscards();
    this.removePickupPile();
    this.removeTable();
    this.removeSkybox();
    this.scene.cameraRoll = this.scene.defaultCameraRoll;
    this.scene.cameraPitch = this.scene.defaultCameraPitch;
    this.scene.zoom = 1;
  }

  removeCards() {
    for (const card of this.scene.getAllCards()) {
      if (card.doc) card.doc.removeCard(card, false);
      else if (card.player) card.player.removeCard(card, false);
      else {
        this.scene.removePlayerCard(card);
        this.scene.removeDocCard(card);
        this.scene.removeModel(card.model);
      }
    }
  }

  removeTricks() {
    while (this.scene.tricks.length) {
      this.scene.removeTrick(this.scene.tricks[0]);
      // These have no rendered model. (Model only has a node in the scene graph).
    }

    for (const player of this.players) {
      player.tricks = [];
    }
  }

  removeDiscards() {
    while (this.scene.discards.length) {
      this.scene.removeDiscard(this.scene.discards[0]);
      // These have no rendered model. (Model only has a node in the scene graph).
    }

    for (const player of this.players) {
      player.discard = null;
    }
  }

  createPickupPile(resetDeck=false) {
    if (resetDeck) {
      this.deck = new Deck(this.scene);
      this.dealt = false;
      this.justDealt = false;
    }

    this.pickupPile = new Pickup(this.scene, this.deck.cards);
    this.scene.setPickupPile(this.pickupPile);
  }

  removePickupPile() {
    this.pickupPile = null;
    this.scene.removePickupPile();
  }

  createTable() {
    this.table = new Table(this.scene);
    this.scene.setTable(this.table);
  }

  removeTable() {
    this.table = null;
    this.scene.removeTable();
  }

  createSkybox() {
    this.skybox = new Skybox(this.scene);
    this.scene.setSkybox(this.skybox);
  }

  removeSkybox() {
    this.skybox = null;
    this.scene.removeSkybox();
  }

  getPlayer(uuid) {
    return this.players.find(player => player.uuid === uuid);
  }

  addPlayer(side, mainPlayer, uuid, name, score) {
    if (side === "front") this.players.unshift(new Player(this.scene, mainPlayer, uuid, name, score, side));
    else if (side === "back") this.players.push(new Player(this.scene, mainPlayer, uuid, name, score, side));
  }

  addPlayerCard(player, cardType) {
    const card = new Card(this.scene, cardType);
    player.addCard(card);
  }

  addPlayerDiscardCard(player, cardType) {
    const card = new Card(this.scene, cardType);
    card.player = player;
    player.discard.addCard(card);
  }

  setPlayerTurns(currentPlayerTurnUUID) {
    const setTurns = () => {
      if (this.players.every(player => player.discard.model.ready)) {
        this.players.forEach((player, inx) => {
          player.turn = (currentPlayerTurnUUID === player.uuid);
          player.discard.model.ws[0].uniforms.colour = [0, (player.turn) ? 1 : 0, 0, 1];
        });
      } else {
        setTimeout(() => setTurns(), 50);
      }
    };

    setTurns();
  }

  sortMainPlayerCards() {
    const mainPlayer = this.players.find(player => player.mainPlayer);
    if (mainPlayer) mainPlayer.sortCards();
  }

  getMainPlayer() {
    return this.players.find(player => player.mainPlayer);
  }

  resizeDeck(size) {
    this.deck.resize(size);
  }

  setMainPlayerCards(cards) {
    const mainPlayerIndex = this.players.indexOf(this.getMainPlayer());

    const setPlayerCards = () => {
      if (this.pickupPile.cards.every(card => card.model.ready)) { // Such that initial texture setting does not override the new texture.
        this.deck.setPlayerCards(mainPlayerIndex, this.players.length, cards);
      } else {
        setTimeout(() => setPlayerCards(), 50);
      }
    };
    setPlayerCards();
  }

  makeCardStartAnimation() {
    return new Animation("upstick", 0); // Used for bot animations in start state
  }

  setCardAnimation(animationObj, playerUUID, cardInx) {
    const player = this.players.find(player => player.uuid === playerUUID);
    const animation = Animation.createAnimation(animationObj);
    if (player && player.cards[cardInx]) player.cards[cardInx].setAnimation(animation, true, false);
  }

  reverseCardAnimation(animationID) {
    for (const player of this.players) {
      for (const card of player.cards) {
        if (card.getAnimationID() === animationID) card.reverseAnimation("up", "upstick");
      }
    }
  }

  removeCardAnimation(animationID) {
    for (const player of this.players) {
      for (const card of player.cards) {
        if (card.getAnimationID() === animationID) card.setAnimation(null, true, false);
      }
    }
  }

  clearAllAnimations() {
    for (const player of this.players) {
      for (const card of player.cards) {
        card.setAnimation(null);
      }
    }
  }

  clearAnimationBacklog() {
    // While loop ensures that if an animation is received while this is happening, it gets played in the correct chronological order instead of asynchronously.
    let animationInfo = this.animationBacklog.shift();
    while (animationInfo) {
      const type = animationInfo[0];
      if (type === "normal") {
        const animationJSON = animationInfo[1];
        const playerUUID = animationInfo[2];
        const cardInx = animationInfo[3];
        this.setCardAnimation(JSON.parse(animationJSON), playerUUID, cardInx);
      } else if (type === "reverse") {
        const animationID = animationInfo[1];
        this.reverseCardAnimation(animationID);
      } else if (type === "remove") {
        const animationID = animationInfo[1];
        this.removeCardAnimation(animationID);
      }
      animationInfo = this.animationBacklog.shift();
    }
  }

  moveDiscardsToTrick(player) {
    if (player) {
      const trick = new Trick(this.scene);
      player.addTrick(trick);

      const x = player.position[0] * 0.4;
      const z = player.position[2] * 0.4;

      trick.model.reset = false;
      this.scene.setTrickModel(trick, x, z, player.tricks.indexOf(trick));
      trick.model.updateWorldMatrix();
      trick.model.reset = true;

      this.players.map(p => p.discard).forEach((discard, inx) => {
        discard.moveBottomCardToTrick(trick, inx);
      });
    }
  }

  addTrick(player, cardTypes) {
    const trick = new Trick(this.scene, cardTypes.map(cardType => new Card(this.scene, cardType)));
    player.addTrick(trick);
  }

  updateScores(scores) {
    this.players.forEach((player, inx) => {
      player.score = scores[inx];
    });
  }

  zoomIn() {
    this.scene.zoomIn();
  }

  zoomOut() {
    this.scene.zoomOut();
  }

  deal() {
    if (!(this.justDealt || this.dealt)) {
      const deckLength = this.pickupPile.cards.length;
      const cardsDealt = []; // Booleans to say if a card has been dealt yet.
      const cardsJustDealt = [];

      const dealCard = (player, cardInx, cardsDealtInx) => {
        if (cardsDealtInx === 0 || cardsJustDealt[cardsDealtInx-1]) {
          this.pickupPile.dealCard(player, cardInx, cardsDealt, cardsDealtInx);
          cardsJustDealt[cardsDealtInx] = true;
        } else {
          setTimeout(() => dealCard(player, cardInx, cardsDealtInx), 50);
        }
      }

      for (let i=0; i<deckLength; ++i) {
        cardsDealt.push(false);
        cardsJustDealt.push(false);
        const player = this.players[i % (this.players.length)];
        const cardInx = Math.floor(i / this.players.length);

        setTimeout(() => dealCard(player, cardInx, i), i*50);;
      }

      this.justDealt = true;

      const clearAnimationBacklogAfterDeal = () => {
        if (cardsDealt.at(-1)) { // When all cards have been dealt.
          this.clearAnimationBacklog();
          this.deck.empty();
          this.dealt = true;
        } else {
          setTimeout(() => clearAnimationBacklogAfterDeal(), 50);
        }
      };

      setTimeout(() => clearAnimationBacklogAfterDeal(), (deckLength-1)*50 + rp.PICKUP_ANIMATION_TIME);
    }
  }

  setState(state) {
    this.state = state;
    this.animationBacklog = [];
  }

  getCardSelection() {
    return this.selection;
  }

  getSelectedCard() {
    return this.selectedCard;
  }

  passCardSelection(direction, cardTypes, cardIndices) {
    const cardsArr = [];
    const nextPlayerArr = [];
    const newCardInxsArr = []; // The indices of where the cards should go
    const numOfCardsArr = [];

    // Collect destination data
    this.players.forEach((player, inx) => {
      const nextPlayerInx = (inx + (this.players.length - direction)) % this.players.length;
      const nextPlayer = this.players[nextPlayerInx];
      const playerCardIndices = cardIndices.slice(inx*3, (inx+1)*3);
      const cards = player.cards.filter((card, cardInx) => playerCardIndices.includes(cardInx));


      if (nextPlayer.mainPlayer) {
        // Set cardTypes of the cards that the mainPlayer is about to receive
        cards.forEach((card, cardInx) => card.changeType(cardTypes[cardInx]));
      } else if (player.mainPlayer) {
        // Make sure cardTypes of cards that the mainPlayer is sending are blank
        cards.forEach((card, cardInx) => card.changeType("blank"));
      }

      cardsArr.push(cards);
      nextPlayerArr.push(nextPlayer);
      newCardInxsArr.push(cardIndices.slice(
        ((nextPlayerInx) * 3) % cardIndices.length,
        (((nextPlayerInx + 1) * 3) % cardIndices.length === 0) ? cardIndices.length : ((nextPlayerInx + 1) * 3) % cardIndices.length,
      ));
      // cardIndices.slice will always take values 0->2, 3->5, 6->8 etc. However, if the second value is 0, then I instead want up to the end of the array.

      numOfCardsArr.push(nextPlayer.cards.length);
    });

    return new Promise((resolve, reject) => {
      // Pass cards to correct destinations (but first, wait until models are ready)
      const passCards = () => {
        if (cardsArr.every(cards => cards.every(card => card.model.ready))) {
          this.players.forEach((player, inx) => {
            player.passCards(cardsArr[inx], nextPlayerArr[inx], newCardInxsArr[inx], numOfCardsArr[inx]);
          });
          resolve();
        } else {
          setTimeout(() => passCards(), 50);
        }
      }

      passCards();
    });
  }
  
  click(card) {
    switch (this.state) {
      case "idle":
        break;
      case "hand-end":
        break;
      case "game-end":
        break;
      case "start": // Select 3 cards to give to an opponent
        if (card.player) this.selection = this.scene.setStartAnimation(card);

        break;
      case "main":
        const playCardBtn = document.querySelector("#play-card");
        const player = card.player;
        if (player && player.mainPlayer && !player.sorting && !player.passingSelection && player.cards.includes(card)) { // Card could be in a trick, not in the hand, but still has a player
          this.selectedCard = this.scene.setMainAnimation(card);
          playCardBtn.dispatchEvent(new Event("click"));
        }

        break;
    }
  }
}

export default Game;
