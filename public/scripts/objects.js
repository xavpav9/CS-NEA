import { m4 } from "./linear-algebra.js";
import { WebsocketHandler } from "./play.js";
import { rp } from "./ui.js";

let id = 1; // id=0 is when nothing is selected

class Node {
  constructor(hasSource=true) {
    this.localMatrix = m4.identity();
    this.worldMatrix = m4.identity();
    this.children = [];
    this.parentNode = null;
    this.hasSource = hasSource;
    if (hasSource) {
      this.source = new TRS(); // This is where the source is updated
      this.currentSource = new TRS(); // The last calculated source
    }
  }

  copySource() {
    if (this.hasSource) {
      TRS.copySource(this.source, this.currentSource);
    }
  }

  setParent(parentNode) {
    if (this.parentNode) {
      this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    }

    if (parentNode) { // so not null
      parentNode.children.push(this);
    }

    this.parentNode = parentNode;
  }

  updateWorldMatrix(parentNodeWorldMatrix=null, updateChildren=true) {
    if (this.hasSource) this.localMatrix = this.source.getMatrix();

    if (parentNodeWorldMatrix || this.parentNode) {
      this.worldMatrix = m4.multiply(parentNodeWorldMatrix || this.parentNode.worldMatrix, this.localMatrix);
    } else {
      this.worldMatrix = structuredClone(this.localMatrix);
    }


    if (updateChildren) this.children.forEach(child => child.updateWorldMatrix());

  }
}

class TRS {
  constructor(translation=[0,0,0], rotation=[0,0,0], scaling=[1,1,1]) {
    this.translation = translation;
    this.rotation = rotation;
    this.scaling = scaling;
  }

  getMatrix() {
    let matrix = m4.scaling(...this.scaling);
    matrix = m4.yaw(matrix, this.rotation[2]);
    matrix = m4.pitch(matrix, this.rotation[1]);
    matrix = m4.roll(matrix, this.rotation[0]);
    return m4.translate(matrix, ...this.translation);
  }

  reset() {
    this.translation = [0, 0, 0];
    this.rotation = [0, 0, 0];
    this.scaling = [1, 1, 1];
  }

  static copySource(src, dest) {
    dest.translation = src.translation;
    dest.rotation = src.rotation;
    dest.scaling = src.scaling;
  }
}

class Model extends Node { // 3D Model
  constructor(type, parentObj, geometryFile, textureFiles, atlasTexcoords=null, hasSource=true) { // override texcoords for card atlas
    super(hasSource);
    this.type = type; // e.g. "card", "player", etc.
    this.parentObj = parentObj; // The instance of the "card", "player", etc.
    this.ws = []; // webgl data (each geometry will have one)

    this.ready = false; // Whether Buffers/vaos/uniforms have been setup
    this.startRendering = false; // Should this model be rendered starting from the next frame
    this.rendering = false; // Should this model be rendered
    this.toBeRemoved = false; // Remove model on next frame
    this.reset = true; // Whether the source animation should reset on each frame

    this.geometries = this.parseGeometry(geometryFile, atlasTexcoords); // promise
    this.images = this.getImage(textureFiles); // not a promise
  }

  static textureCache = {};
  getImage(filenames) {
    const images = [];
    for (const filename of filenames) {
      const image = new Image();
      if (typeof filename === "string") {
        const file = `../textures/${filename}`;
        const key = JSON.stringify(file);
        if (Model.textureCache[key]) {
          images.push(Model.textureCache[key]);
          continue;
        }
        image.src = file;
        Model.textureCache[key] = image;
        images.push(image);
      } else {
        images.push(filename); // Filename can also just be the texture itself
      }
    }

    return images;
  }


  static properties = {
    v: function(geometry, args) {
      geometry.vertices.push(args.filter(val => val.length).map(parseFloat).filter(val => !Number.isNaN(val)));
    },

    f: function(geometry, args) {
      for (let i=0; i<args.length-2; ++i) {
        for (let j=0; j<3; ++j) {
          const face = args[(j === 0) ? 0 : i+j].split("/").map(parseFloat).map(val => Number.isNaN(val) ? null : val);
          while (face.length < 3) face.push(null);
          geometry.faces.push(face);
        };
      };
    },

    vn: function(geometry, args) {
      geometry.normals.push(args.filter(val => val.length).map(parseFloat).filter(val => !Number.isNaN(val)));
    },

    vt: function(geometry, args) {
      geometry.texcoords.push(args.filter(val => val.length).map(parseFloat).filter(val => !Number.isNaN(val)));
    },

    "#": function(geometry, args) {},
    o: function(geometry, args) {},
  }


  static geometry = {
    vertices: [],
    faces: [],
    texcoords: [],
    normals: [],

    originalTexcoords: [], // texcoords can be changed, but need the original in order to be calculated.

    bufferData: [],
    normalBufferData: [],
    texcoordBufferData: [],

    hasVertices: true,
    hasTexcoords: false,
    hasNormals: false,
  }


  static geometryCache = {};
  async parseGeometry(filename, atlasTexcoords=null) { // obj files only
    const file = `../models/${filename}`;
    const key = JSON.stringify([file, atlasTexcoords]); // TODO: May not actually store properly?
    if (Model.geometryCache[key]) return structuredClone(Model.geometryCache[key]); // structuredClone since geometry can be edited for texcoord changes. Therefore, the changes would affect other models with the same geometry and original atlas texcoords.

    const response = await fetch(file)
    const data = await response.text();
    const lines = data.split("\n");

    let currentGeometry = structuredClone(Model.geometry);
    const geometries = [currentGeometry];

    for (const untrimmedLine of lines) {
      const line = untrimmedLine.trim().split(" ");
      if (line.length < 2) continue;
      const property = line[0];
      const args = line.slice(1);

      if (["o", "g"].includes(property)) {
        if (currentGeometry.faces.length === 0) { // No data has been recorded
          geometries.splice(geometries.indexOf(currentGeometry), 1);
        }
        // Vertices, texcoord and normals are shared throughout the file.
        const newGeometry = structuredClone(Model.geometry);
        newGeometry.vertices = currentGeometry.vertices;
        newGeometry.texcoords = currentGeometry.texcoords;
        newGeometry.normals = currentGeometry.normals;
        currentGeometry = newGeometry;

        geometries.push(currentGeometry);
      } else if (Object.keys(Model.properties).includes(property)) Model.properties[property](currentGeometry, args);
    }

    for (const geometry of geometries) {
      geometry.originalTexcoords = structuredClone(geometry.texcoords);
      if (atlasTexcoords !== null) {
        this.setAtlasTexcoords(atlasTexcoords, geometry);
      }

      // Check which properties this model has (vertices, texcoords & normals)
      const firstFace = geometry.faces[0]; // All faces have will have the same components (v, vt, vn or vtn);
      geometry.hasTexcoords = (firstFace[1] === null) ? false : true;
      geometry.hasNormals = (firstFace[2] === null) ? false : true;

      this.setBufferData(geometry);
    }

    Model.geometryCache[key] = structuredClone(geometries);
    return geometries;
  }

  setAtlasTexcoords(atlasTexcoords, geometry) {
    // atlasTexcoords = [[minx, maxx], [miny, maxy]] for the front face, then again for the back face.
    // texcoord = [0,0], [0,1], [1,0] or [1,1]
    let count = 0; // <4 = front face, >=4 = backface
    for (const texcoord of geometry.originalTexcoords) {
      for (let i=0; i<2; ++i) {
        geometry.texcoords[count][i] = atlasTexcoords[Math.floor(count / 4)][i][texcoord[i]];
      }
      count++;
    }
  }

  setBufferData(geometry) {
    // Fill in buffers with face data
    geometry.texcoordBufferData = [];
    geometry.normalBufferData = [];
    for (const face of geometry.faces) {
      geometry.bufferData.push(...geometry.vertices[face[0]-1]);
      if (geometry.hasTexcoords) geometry.texcoordBufferData.push(...geometry.texcoords[face[1]-1]);
      if (geometry.hasNormals) geometry.normalBufferData.push(...geometry.normals[face[2]-1]);
    }
  }
}

class Card {
  constructor(scene, cardType) {
    this.scene = scene;
    this.type = cardType;
    this.player = null;
    this.doc = null;
    this.animation = null;
    this.randomness = Math.random(); // A constant random number for variation in card placement
    this.animationPosition = [0, 0, 0]; // A position being used for an animation

    this.id = id; // picking id
    id++;

    const back = this.getTexcoords("back");
    const texcoords = this.getTexcoords(this.type);
    this.model = new Model("card", this, Card.geometryFile, [Card.textureFile], [texcoords, back]);
  }

  static geometryFile = "card.obj";
  static textureFile = "card-atlas.png";

  async changeType(cardType) {
    this.type = cardType;

    const back = this.getTexcoords("back");
    const texcoords = this.getTexcoords(this.type);
    const atlasTexcoords = [texcoords, back];

    const geometry = (await this.model.geometries)[0];
    this.model.setAtlasTexcoords(atlasTexcoords, geometry);
    this.model.setBufferData(geometry);
    this.scene.setTextureBuffer(this.model.ws[0], geometry.texcoordBufferData);
  }

  setAnimation(animation, force=false) {
    if (animation === null) {
      if (this.animation && this.animation.fromClient && this.player) WebsocketHandler.sendCardAnimation(this.animation, this, false, true); // Remove old animation
      this.animation = null;
    } else if (force || this.animation === null || animation.priority > this.animation.priority) {
      if (this.animation && this.animation.fromClient) WebsocketHandler.sendCardAnimation(this.animation, this, false, true); // Remove old animation
      this.animation = animation;
      if (this.animation.fromClient) WebsocketHandler.sendCardAnimation(animation, this); // Send new animation
    }
  }

  animate() {
    if (this.animation !== null) {
      this.animation.update(this);
    }
  }

  reverseAnimation(...types) {
    if (this.animation && types.includes(this.animation.type)) {
      this.animation.reverse();
      if (this.animation.fromClient) WebsocketHandler.sendCardAnimation(this.animation, this, true);
    }
  }

  isAnimationReversed() {
    return (this.animation) ? this.animation.reversed : null;
  }

  getAnimationType() {
    return (this.animation) ? this.animation.type : null;
  }

  getAnimationID() {
    return (this.animation) ? this.animation.id : null;
  }

  getAnimationStart() {
    return (this.animation) ? this.animation.start : null;
  }

  getAnimation() {
    return this.animation;
  }

  getTexcoords(type) {
    // 1989x895, 11px gap between images (and at top and bottom)
    const pixelX = 1/1989;
    const pixelY = 1/895;
    const blank = [[pixelX*7, pixelX*10], [1-0, 1-pixelY*10]];
    const back = [[0, pixelX*5], [1-0, 1-pixelY*10]];

    if (type === "blank") return blank;
    else if (type === "back") return back;

    const gapX = pixelX * 11;
    const gapY = pixelY * 11;

    const num = type.slice(0, -1);
    const suit = type.slice(-1);

    const cardHeight = 1/4;
    const cardWidth = 1/13;

    const x = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "j", "q", "k"].indexOf(num)/13;
    const y = ["h", "d", "c", "s"].indexOf(suit)/4;

    if (x < 0 || y < 0) return blank;

    return [
      [x + gapX, x + cardWidth],
      [1-(y + gapY), 1-(y + cardHeight)],
    ];
  }
}

class DOC { // Deck of Cards
  constructor(scene, cards=[]) {
    this.scene = scene;
    // this.type = type; // discard or pickup or trick
    this.cards = [];
    this.model = new Model("doc", this, "card.obj", ["card-atlas.png"]); // TODO: Replace placeholder arguments.
    this.player = null;

    cards.forEach(card => this.addCard(card));
  }

  addCard(card, index=-1) {
    card.doc = this;
    card.player = this.player
    if (index === -1) this.cards.push(card);
    else this.cards.splice(index, 0, card);

    this.scene.addDocCard(card);
  }

  removeCard(card, keepModel=true) {
    if (this.cards.includes(card)) {
      card.doc = null;
      this.cards.splice(this.cards.indexOf(card), 1);
      this.scene.removeDocCard(card);
      if (!keepModel) this.scene.removeModel(card.model);
    }
  }
}

class Pickup extends DOC {
  constructor(scene, cards=[]) {
    super(scene, cards);
    this.topCardOffset = 0;
  }

  empty() {
    while (this.cards.length) {
      this.popCard(false);
    }
  }

  popCard(keepModel=true) {
    const keepParent = keepModel;

    if (this.cards.length) {
      const card = this.cards.pop();
      this.scene.removeDocCard(card, keepParent); // keepParent===false prevents setting of parent for scene graph, since it can sometimes override the setting of this parent in the player.addCard when lagging.

      if (!keepModel) this.scene.removeModel(card.model);

      return card;
    } else return false;
  }

  topCard() {
    return (this.cards.length) ? this.cards.at(-1 - this.topCardOffset) : false;
  }
  
  dealCard(player, cardInx, cardsDealt=null, cardsDealtInx=0) {
    const card = this.topCard();
    this.topCardOffset++; // Keep card in pickup pile, but it is not actually the top card

    this.scene.dealCard(card, player, cardInx, animation => {
      // Halt any rendering
      card.setAnimation(null);
      card.model.startRendering = false;
      card.model.rendering = false;

      // So that game knows when cards have finished being dealt.
      if (cardsDealt) cardsDealt[cardsDealtInx] = true;

      // Move card from here to player
      this.popCard();
      this.topCardOffset--;
      player.addCard(card);
    });
  }
}

class Trick extends DOC {
  constructor(scene, cards=[]) {
    super(scene, cards);
  }
}

class Discard extends DOC {
  constructor(scene, cards=[]) {
    super(scene, cards);
    this.model = new Model("discard", this, Discard.geometryFile, [Discard.textureFile]);
  }

  static geometryFile = "discard.obj";
  static textureFile = "card-atlas.png";

  moveBottomCardToTrick(trick, cardInx) {
    const card = this.cards.shift();
    if (card) {
      trick.addCard(card);

      this.scene.moveDiscardToTrick(card, trick, cardInx);
    }
  }
}

class Player {
  constructor(scene, mainPlayer, uuid, name, score=0, side="back") {
    this.scene = scene;
    this.cards = [];
    this.tricks = [];
    this.discard = new Discard(this.scene);

    this.uuid = uuid;
    this.name = name;
    this.score = score;

    this.mainPlayer = mainPlayer; // Whether this player is the current client or not.
    this.turn = false; // Whether it is this player's turn. For visual use (server handles practical use).
    this.sorting = false; // Whether players cards are currently being sorted or not.
    this.passingSelection = false; // Whether the player is awaiting a pass-cards from server or not.

    // Rendering attributes
    this.model = new Model("player", this, "head.obj", ["head.png", "eye.png", "eye.png"], null, false);
    this.displayName = new Text(this.scene, this.name, 100, 20);
    this.position = [0, 0, 0]; // Position in world
    this.angle = 0; // Angle around table

    // Set up player rendering
    this.scene.addPlayer(this, side);

    this.discard.player = this;
    this.scene.addDiscard(this.discard);
  }

  addCard(card, index=-1) {
    card.player = this;
    card.doc = null;

    if (index !== -1) this.cards.splice(index, 0, card);
    else this.cards.push(card);

    this.scene.addPlayerCard(card);
  }

  removeCard(card, keepModel=true) {
    if (this.cards.includes(card)) {
      card.player = null;
      this.cards.splice(this.cards.indexOf(card), 1);
      this.scene.removePlayerCard(card);
      if (!keepModel) this.scene.removeModel(card.model);
    }
  }

  addTrick(trick) {
    trick.player = this;
    trick.cards.forEach(card => card.player = this);

    this.tricks.push(trick);
    this.scene.addTrick(trick);
  }

  playCard(card) {
    this.cards.splice(this.cards.indexOf(card), 1);
    this.discard.addCard(card);

    this.scene.playCard(card);
  }

  passCards(cards, otherPlayer, newCardInxs, numOfCards) { // Cards go to another player
    cards.forEach((card, inx) => {
      this.scene.passCard(card, otherPlayer, newCardInxs[inx], numOfCards, (animation) => {
        card.setAnimation(null);
        card.animationPosition = [0, 0, 0];

        card.model.startRendering = false;
        card.model.rendering = false;

        this.removeCard(card);
        otherPlayer.addCard(card, newCardInxs[inx]);
      });
    });
  }

  moveCards(cards, cardTypes) { // Cards stay with current player
    const newCardInxs = this.cards.map(card => cardTypes.indexOf(card.type));

    cards.forEach((card, inx) => {
      const oldAnimation = card.getAnimation();
      card.setAnimation(null);
      this.scene.moveCard(card, newCardInxs[inx], animation => {
        card.setAnimation(oldAnimation, true); // e.g. if the card was selected, it will keep upstick
      });
    });

    setTimeout(() => this.sorting = false, rp.MOVECARD_ANIMATION_TIME); // Just in case lag prevents sorting from becoming false

    this.cards.sort((a, b) => cardTypes.indexOf(a.type) - cardTypes.indexOf(b.type));
  }

  sortCards() {
    if (!this.sorting && !this.passingSelection) {
      this.sorting = true;

      const cardTypes = this.cards.map(card => card.type);

      const priorityNum = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "j", "q", "k", "1"];
      const prioritySuit = ["h", "s", "d", "c"];

      cardTypes.sort((a, b) => {
        const numA = a.slice(0, -1);
        const numB = b.slice(0, -1);
        const suitA = a.slice(-1);
        const suitB = b.slice(-1);

        const priorityA = priorityNum.indexOf(numA) + 100 * prioritySuit.indexOf(suitA);
        const priorityB = priorityNum.indexOf(numB) + 100 * prioritySuit.indexOf(suitB);

        return priorityA - priorityB;
      });

      // Only animate if cards are not sorted
      if (!this.cards.every((card, inx) => card.type === cardTypes[inx])) {
        this.moveCards(this.cards, cardTypes);
      } else {
        this.sorting = false;
      }
    }
  }
}

class Animation { // Information about an animation currently taking place.
  constructor(type, time, currentTime=0, customTranslation=[0,0,0], callback=null, id=null, fromClient=true) { // time/ms
    // type could be changing a game state, placing a card, declaring the winner etc.
    this.reversed = false;
    this.type = type;
    this.id = id ?? Math.floor(Math.random() * 1_000_000_000_000);
    this.fromClient = fromClient; // Whether the animation is from the client or server
    this.customTranslation = customTranslation;
    this.callback = callback;

    this.maxTime = time;
    this.currentTime = currentTime; // Storing this for createAnimation();
    this.start = Date.now() - currentTime;
    this.priority = Animation.priorityScale[type]; // Higher = more priority (1+);
  }

  static createAnimation(ao) { // ao (animationObj) is what the websocket sends for an animation
    return (ao) ? new Animation(ao.type, ao.maxTime, ao.currentTime, ao.customTranslation, null, ao.id, false) : null;
  }

  static priorityScale = {
    up: 1,
    upstick: 2,
    play: 3,
    pickup: 3,
    passCard: 3,
    moveCard: 3,
    trick: 3,
  }

  reverse() {
    this.reversed = !this.reversed;
    const timeElapsed = Math.min(this.maxTime, Date.now() - this.start)
    this.start = Date.now() - (this.maxTime - timeElapsed);
  }

  update(object) {
    const timeFraction = (this.maxTime > 0) ? Math.min(this.maxTime, Date.now() - this.start) / this.maxTime : 1; // this.maxTime can be 0 for instant animations
    const multiplier = (this.reversed) ? 1 - timeFraction : timeFraction;

    switch (this.type) {
      case "up":
      case "upstick":
        object.model.source.translation = [0, 1, -0.25].map(val => val * multiplier);
        break;
      case "moveCard":
      case "pickup":
      case "play":
      case "trick":
        object.model.source.translation = this.customTranslation.map(val => val * multiplier);
        break;
      case "passCard":
        object.model.source.rotation[0] = Math.PI; // Facedown
        object.model.source.translation = object.animationPosition.map((val, inx) => 
          val + this.customTranslation.map(val => val * multiplier)[inx]
        );
        break;
    }

    if (timeFraction === 1) { // Reached end of animation.
      if (this.callback) this.callback(this);
      else if (this.reversed) object.setAnimation(null, false); // Cancels animation when back in original place
    };
  }
}

class Table {
  constructor(scene) {
    this.scene = scene;
    this.model = new Model("table", this, Table.geometryFile, [Table.textureFile]);
  }

  static geometryFile = "table.obj";
  static textureFile = "table.png";
}

class Text {
  constructor(scene, text, width, height) {
    this.scene = scene;
    this.texture = Text.makeTextCanvas(text, width, height);
    this.model = new Model("text", this, Text.geometryFile, [this.texture]);
    this.position = [0, 0, 0]; // Position of parentObj in world
  }

  static geometryFile = "unit-quad.obj";

  static makeTextCanvas(text, width, height) {
    const textContext = document.createElement("canvas").getContext("2d");

    textContext.canvas.width = width;
    textContext.canvas.height = height;

    // Set up textContext
    textContext.font = "20px monospace";
    textContext.textAlign = "center";
    textContext.textBaseline = "middle";
    textContext.fillStyle = "black";


    textContext.clearRect(0, 0, width, height);
    textContext.fillText(text, width/2, height/2);
    // textContext.fillRect(0, 0, width, height);

    return textContext.canvas;
  }
}

class Skybox {
  constructor(scene) {
    this.scene = scene;
    this.model = new Model("skybox", this, Skybox.geometryFile, [Skybox.textureFile]);
  }

  static geometryFile = "quad.obj";
  static textureFile = "room-skybox.png";
}

export {
  Model,
  Card,
  Player,

  Animation,

  Node,
  TRS,

  DOC,
  Pickup,
  Discard,
  Trick,

  Table,
  Skybox,
};
