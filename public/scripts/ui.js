import {m3, m4, v3} from "./linear-algebra.js";
import {Node, Animation} from "./objects.js";

const rp = { // Rendering Parameters
  ANGLE_SEPARATION: Math.PI/32, // Separation of cards on circle around player.
  CARD_DIST: 20, // Radius of circle which cards lie on from the player.
  DIP: -5, // How far cards are below line-of-sight of player.

  TRICK_COLUMN_SEPARATION: 0.35,
  TRICK_ROW_SEPARATION: 0.5,
  TRICK_SEPARATION_FROM_CENTRE: 0.4,
  TRICKS_PER_ROW: 5,

  UP_ANIMATION_TIME: 150,
  PLAY_ANIMATION_TIME: 1000,
  PICKUP_ANIMATION_TIME: 2000,
  PASSCARD_ANIMATION_TIME: 2000,
  MOVECARD_ANIMATION_TIME: 1500,
  DISCARDTOTRICK_ANIMATION_TIME: 1500,
}

class Scene {
  constructor(canvas, game) {
    this.canvas = canvas;
    this.gl = this.canvas.getContext("webgl2");
    this.game = game; // The game using the scene. Required such that inputs can be delivered.

    this.players = [];
    this.playerCards = [];

    this.tricks = [];
    this.discards = [];
    this.docCards = [];

    this.models = [];
    this.textureCount = 1; // 0 is the picking texture
    this.textures = [null]; // Cache of textures

    this.cameraPosition = [0, 20, 34];
    this.lightPosition = [0, 0, 0];
    this.origin = new Node(); // Root node of scene graph
    this.currentID = 0; // Current thing being picked (0 = nothing)
    this.active = true; // Whether rendering or not
    this.pickupPile = null; // Pickup pile at centre
    this.table = null; // Table underneath
    this.skybox = null; // Background

    this.zoom = 1;
    this.dragging = false;
    this.draggingSensitivity = 2.2;
    this.mouseX = -1;
    this.mouseY = -1;
    this.mouseXClick = -1;
    this.mouseYClick = -1;

    this.defaultCameraRoll = -Math.atan2(this.cameraPosition[1], this.cameraPosition[2]) - Math.PI/64;
    this.defaultCameraPitch = Math.PI/2;
    this.cameraRoll = this.defaultCameraRoll;
    this.cameraPitch = this.defaultCameraPitch;
    this.deltaCameraRoll = 0; // difference in roll/pitch due to a drag
    this.deltaCameraPitch = 0;

    this.gl.canvas.addEventListener("mousemove", evt => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseX = evt.clientX - rect.left;
      this.mouseY = evt.clientY - rect.top;
    });

    this.gl.canvas.addEventListener("mouseup", evt => {
      this.dragging = false;
      this.cameraRoll += this.deltaCameraRoll;
      this.cameraPitch += this.deltaCameraPitch;
      this.deltaCameraRoll = 0;
      this.deltaCameraPitch = 0;
      this.mouseXClick = -1;
      this.mouseYClick = -1;
    });

    this.gl.canvas.addEventListener("mousedown", evt => {
      if (evt.button === 1) {
        this.dragging = true;
        const rect = this.canvas.getBoundingClientRect();
        this.mouseXClick = evt.clientX - rect.left;
        this.mouseYClick = evt.clientY - rect.top;
      };
    });

    this.gl.canvas.addEventListener("click", evt => {
      if (evt.button === 0 && this.currentID !== 0) {
        const card = this.getAllCards().find(val => val.id === this.currentID);

        if (card) this.game.click(card);
      }
    });

    this.programs = (async () => {
      // Vertices + Colour program
      const vsResponse = await fetch("../shaders/vs.glsl");
      const vsSource = await vsResponse.text();
      const vs = this.createShader(this.gl.VERTEX_SHADER, vsSource);


      const fsResponse = await fetch("../shaders/fs.glsl");
      const fsSource = await fsResponse.text();
      const fs = this.createShader(this.gl.FRAGMENT_SHADER, fsSource);

      const program = this.createProgram(vs, fs);

      // Textures + Normals program
      const vsTexResponse = await fetch("../shaders/vsTex.glsl");
      const vsTexSource = await vsTexResponse.text();
      const vsTex = this.createShader(this.gl.VERTEX_SHADER, vsTexSource);

      const fsTexResponse = await fetch("../shaders/fsTex.glsl");
      const fsTexSource = await fsTexResponse.text();
      const fsTex = this.createShader(this.gl.FRAGMENT_SHADER, fsTexSource);

      const texProgram = this.createProgram(vsTex, fsTex);

      // Textures + Normals (lighting) program
      const vsLightingResponse = await fetch("../shaders/vsLighting.glsl");
      const vsLightingSource = await vsLightingResponse.text();
      const vsLighting = this.createShader(this.gl.VERTEX_SHADER, vsLightingSource);

      const fsLightingResponse = await fetch("../shaders/fsLighting.glsl");
      const fsLightingSource = await fsLightingResponse.text();
      const fsLighting = this.createShader(this.gl.FRAGMENT_SHADER, fsLightingSource);

      const lightingProgram = this.createProgram(vsLighting, fsLighting);

      // Picking program
      const vsPickingResponse = await fetch("../shaders/vsPicking.glsl");
      const vsPickingSource = await vsPickingResponse.text();
      const vsPicking = this.createShader(this.gl.VERTEX_SHADER, vsPickingSource);


      const fsPickingResponse = await fetch("../shaders/fsPicking.glsl");
      const fsPickingSource = await fsPickingResponse.text();
      const fsPicking = this.createShader(this.gl.FRAGMENT_SHADER, fsPickingSource);

      const pickingProgram = this.createProgram(vsPicking, fsPicking);

      // Text program
      const vsTextResponse = await fetch("../shaders/vsText.glsl");
      const vsTextSource = await vsTextResponse.text();
      const vsText = this.createShader(this.gl.VERTEX_SHADER, vsTextSource);


      const fsTextResponse = await fetch("../shaders/fsText.glsl");
      const fsTextSource = await fsTextResponse.text();
      const fsText = this.createShader(this.gl.FRAGMENT_SHADER, fsTextSource);

      const textProgram = this.createProgram(vsText, fsText);

      // Skybox program
      const vsSkyboxResponse = await fetch("../shaders/vsSkybox.glsl");
      const vsSkyboxSource = await vsSkyboxResponse.text();
      const vsSkybox = this.createShader(this.gl.VERTEX_SHADER, vsSkyboxSource);


      const fsSkyboxResponse = await fetch("../shaders/fsSkybox.glsl");
      const fsSkyboxSource = await fsSkyboxResponse.text();
      const fsSkybox = this.createShader(this.gl.FRAGMENT_SHADER, fsSkyboxSource);

      const skyboxProgram = this.createProgram(vsSkybox, fsSkybox);

      return [program, texProgram, lightingProgram, pickingProgram, textProgram, skyboxProgram];
    })();
  }


  setStartAnimation(card) {
    const player = card.player;

    if (player && player.mainPlayer) {
      // Keep card in air when clicked, and go down when clicked again.
      if (card.getAnimationType() === "up" || card.getAnimationType() === null) {
        // Max 3 cards up at once.
        const upCards = this.playerCards.filter(card => card.getAnimationType() === "upstick" && card.player === player);
        upCards.sort((a, b) => b.getAnimationStart() - a.getAnimationStart()); // cards go from newest to oldest
        upCards.slice(2).forEach(card => {
          card.setAnimation(new Animation("up", rp.UP_ANIMATION_TIME, rp.UP_ANIMATION_TIME), true);
          card.reverseAnimation("up");
        });

        card.setAnimation(new Animation("upstick", 0));
      } else {
        card.setAnimation(new Animation("up", rp.UP_ANIMATION_TIME, rp.UP_ANIMATION_TIME), true);
      }
    }

    return this.playerCards.filter(card => card.getAnimationType() === "upstick" && card.player === player);
  }

  setMainAnimation(card) {
    return card;

    /* Possibility to add an animation on selection. e.g. an upstick: */
  }

  playCard(card) {
    // Position of card relative to origin
    const position = card.model.worldMatrix.slice(12,15);

    // Set origin of position to the discard model
    // world_position = trs * relative_position
    // therefore: relative_position = inverseTrs * world_position
    const trsMatrix = card.player.discard.model.currentSource.getMatrix();
    const trsInverseMatrix = m4.inverse(trsMatrix);
    const positionRelativeToDiscard = position.concat(1).map((val, inx, arr) => {
      let newVal = 0;
      for (let i=0; i<4; ++i) {
        newVal += arr[i] * trsInverseMatrix[inx + 4*i];
      }
      return newVal;
    }).slice(0, 3);

    // for (let i=0; i<3; ++i) position[i] -= card.player.discard.model.source.translation[i];

    this.playerCards.splice(this.playerCards.indexOf(card), 1);

    card.setAnimation(new Animation("play", rp.PLAY_ANIMATION_TIME, rp.PLAY_ANIMATION_TIME, positionRelativeToDiscard));
    card.reverseAnimation("play");
  }

  zoomIn() {
    if (this.zoom <= 9.9) this.zoom += 0.05;
  }

  zoomOut() {
    if (this.zoom >= 0.1) this.zoom -= 0.05;
  }

  async addPlayer(player, side) {
    if (side === "back") this.players.push(player);
    else this.players.unshift(player);
    player.model.setParent(this.origin);
    player.displayName.model.setParent(this.origin);
    this.addModel(player.model, "lighting");
    this.addModel(player.displayName.model, "text");

    if (player.mainPlayer) player.position = this.cameraPosition;

    // Lay out players in a regular polygon around centre
    const playerCount = this.players.length;
    if (playerCount > 1) {
      const start = this.players.reduce((acc, p, inx) => (p.mainPlayer) ? inx : acc, 0);
      let count = 1;

      for (let i=((start + 1)%playerCount); i!=start; i=(i+1)%playerCount) {
        // Multiply position by rotation matrix
        const angle = -2 * count * Math.PI / playerCount; // negative so that play is clockwise
        const matrix = m4.pitchRotation(angle);
        const position = this.cameraPosition.concat(0).map((val, inx, arr) => {
          return arr.reduce((acc, cur, row) => {
            return acc + cur * matrix[inx + row * 4];
          }, 0);
        }).slice(0, 3);
        this.players[i].position = position;
        this.players[i].angle = angle;
        count++;
      }
    }
  }


  removePlayer(player) {
    if (this.players.includes(player)) {
      this.players.splice(this.players.indexOf(player), 1);
      this.removeModel(player.model);
      this.removeModel(player.displayName.model);
      player.model.setParent(null);
      player.displayName.model.setParent(null);
    }
  }


  addTrick(trick, player) {
    this.tricks.push(trick);

    trick.model.setParent(this.origin);
  }


  removeTrick(trick) {
    if (this.tricks.includes(trick)) {
      this.tricks.splice(this.tricks.indexOf(trick), 1);
      trick.model.setParent(null);
    }
  }


  addDiscard(discard, player) {
    this.discards.push(discard);

    discard.model.setParent(this.origin);
    this.addModel(discard.model);
  }


  removeDiscard(discard) {
    if (this.discards.includes(discard)) {
      this.discards.splice(this.discards.indexOf(discard), 1);
      this.removeModel(discard.model);
      discard.model.setParent(null);
    }
  }


  setPickupPile(pickup) {
    this.pickupPile = pickup;

    pickup.model.setParent(this.origin);
  }


  removePickupPile() {
    if (this.pickupPile) {
      this.pickupPile.model.setParent(null);
      this.pickupPile = null;
    }
  }


  setTable(table) {
    this.table = table;

    this.addModel(table.model, "lighting");
    this.table.model.setParent(this.origin);
  }


  removeTable() {
    if (this.table) {
      this.table.model.setParent(null);
      this.removeModel(this.table.model);
      this.table = null;
    }
  }


  setSkybox(skybox) {
    this.skybox = skybox;

    this.addModel(skybox.model, "skybox");
    this.skybox.model.setParent(this.origin);
  }


  removeSkybox() {
    if (this.skybox) {
      this.skybox.model.setParent(null);
      this.removeModel(this.skybox.model);
      this.skybox = null;
    }
  }


  async addPlayerCard(card) {
    if (!this.playerCards.includes(card)) this.playerCards.push(card);

    card.model.setParent(card.player.model);

    if (!card.model.ready) {
      if (!this.models.includes(card.model)) this.addModel(card.model, "lighting");
    } else {
      card.model.startRendering = true;
    }
  }


  removePlayerCard(card, keepParent=false) { // Scene graph parent.
    if (this.playerCards.includes(card)) {
      this.playerCards.splice(this.playerCards.indexOf(card), 1);
      if (!keepParent) card.model.setParent(null);
    }
  }


  async addDocCard(card) {
    if (!this.docCards.includes(card)) this.docCards.push(card);

    card.model.setParent(card.doc.model);

    if (!card.model.ready) {
      if (!this.models.includes(card.model)) this.addModel(card.model, "lighting");
    }
  }


  removeDocCard(card, keepParent=false) { // Scene graph parent.
    if (this.docCards.includes(card)) {
      this.docCards.splice(this.docCards.indexOf(card), 1);
      if (!keepParent) card.model.setParent(null);
    }
  }


  async addModel(model, programType) { // 2/3D model
    let size, type, normalise, stride, offset;
    let mipLevel, internalFormat, srcFormat, srcType;

    const lighting = (programType === "lighting");
    const text = (programType === "text");
    const skybox = (programType === "skybox");

    const geometries = await model.geometries;
    const [program, texProgram, lightingProgram, pickingProgram, textProgram, skyboxProgram] = await this.programs;

    for (let i=0; i<geometries.length; ++i) {
      const geometry = geometries[i];
      const w = {}; // webgl data
      w.count = geometry.bufferData.length / ((text || skybox) ? 2 : 3); // Text and skybox are 2d
      w.vao = this.gl.createVertexArray();
      w.uniforms = {};
      w.uniformLocations = {};

      if (!(geometry.hasNormals || geometry.hasTexcoords)) {
        w.program = program;
        w.uniformLocations.colour = this.gl.getUniformLocation(w.program, "u_colour");
        w.uniforms.colour = [0, 0, 0, 1];
      } else {
        w.program = (skybox) ? skyboxProgram : (text) ? textProgram : (lighting) ? lightingProgram : texProgram;
        w.texcoordAttribLocation = this.gl.getAttribLocation(w.program, "a_texcoord");
        w.normalAttribLocation = this.gl.getAttribLocation(w.program, "a_normal");

        if (lighting) {
          w.uniformLocations.glossy = this.gl.getUniformLocation(w.program, "u_glossy");
          w.uniformLocations.lightPosition = this.gl.getUniformLocation(w.program, "u_lightPosition");
          w.uniformLocations.cameraPosition = this.gl.getUniformLocation(w.program, "u_cameraPosition");
        }

        // Set up normal buffer
        if (geometry.hasNormals) {
          w.normalBuffer = this.gl.createBuffer();
          this.gl.bindBuffer(this.gl.ARRAY_BUFFER, w.normalBuffer);
          this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array(geometry.normalBufferData), this.gl.STATIC_DRAW);
          this.gl.bindVertexArray(w.vao);
          this.gl.enableVertexAttribArray(w.normalAttribLocation);
          size = 3;
          type = this.gl.FLOAT;
          normalise = false;
          stride = 0;
          offset = 0;
          this.gl.vertexAttribPointer(w.normalAttribLocation, size, type, normalise, stride, offset);
        }


        if (geometry.hasTexcoords || skybox) {
          if (!skybox) { // Skybox does not have texcoords
            w.uniformLocations.image = this.gl.getUniformLocation(w.program, "u_image");
            this.setTextureBuffer(w, geometry.texcoordBufferData);
          }

          w.textureUnit = 0;
          const image = model.images[i];
          if (image) {
            // If texture already in use, use that textureUnit.
            if (this.textures.includes(image)) { // Check for duplicate image
              w.textureUnit = this.textures.indexOf(image);
            } 

            if (image.tagName === "CANVAS") { // Check for duplicate canvas image
              const imageData = image.getContext("2d").getImageData(0, 0, image.width, image.height).data;
              for (const otherImage of this.textures.slice(1)) {
                if (otherImage.tagName === "CANVAS") {
                  const otherImageData = otherImage.getContext("2d").getImageData(0, 0, image.width, image.height).data;
                  if (imageData.length === otherImageData.length && imageData.filter((val, inx) => val === otherImageData[inx]).length === imageData.length) { // If all values are the same.
                    w.textureUnit = this.textures.indexOf(otherImage);
                    break;
                  }
                }
              }
            }

            if (w.textureUnit === 0) {
              if (skybox) {
                const setUpCubeMap = () => {
                  // Get the faces for the cube map
                  const images = [];
                  for (let j=0; j<6; ++j) {
                    const imageCanvas = document.createElement("canvas");
                    const context = imageCanvas.getContext("2d");

                    const sideLength = image.width/4; // or image.height/3. Side length of actual image
                    const sideOffset = 2; // Cut off piece of image, such that no lines seep through at the edges.
                    const offsetSideLength = sideLength - 2*sideOffset;

                    imageCanvas.width = offsetSideLength;
                    imageCanvas.height = offsetSideLength;

                    /*
                     * image looks like this:
                     * -@--
                     * @@@@
                     * -@--
                     * Where @ is a face of the cube.
                     *
                     */

                    let sourceX = sideOffset, sourceY = sideOffset;
                    if (j === 0 || j === 5) {
                      // Image needs to be flipped for +-Y due to how they are stored. flips along left/top, so must translate first.
                      context.translate(offsetSideLength, offsetSideLength);
                      context.scale(-1, -1);
                      sourceX += sideLength;
                      if (j === 5) sourceY += 2*sideLength;
                    } else {
                      sourceX += (j-1)*sideLength;
                      sourceY += sideLength;
                    }
                    const sourceWidth = offsetSideLength;
                    const sourceHeight = offsetSideLength;
                    
                    const destinationX = 0;
                    const destinationY = 0;
                    const destinationWidth = offsetSideLength;
                    const destinationHeight = offsetSideLength;

                    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, destinationX, destinationY, destinationWidth, destinationHeight);
                    images.push(imageCanvas);
                  }

                  
                  const texture = this.gl.createTexture();
                  this.gl.activeTexture(this.gl.TEXTURE0 + w.textureUnit);
                  this.gl.bindTexture(this.gl.TEXTURE_CUBE_MAP, texture);

                  this.gl.texParameteri(this.gl.TEXTURE_CUBE_MAP, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR_MIPMAP_LINEAR);

                  this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false); // Keep flipped y

                  mipLevel = 0;
                  internalFormat = this.gl.RGBA;
                  srcFormat = this.gl.RGBA;
                  srcType = this.gl.UNSIGNED_BYTE;

                  for (let j=0; j<6; ++j) {
                    const target = [
                      this.gl.TEXTURE_CUBE_MAP_POSITIVE_Y,
                      this.gl.TEXTURE_CUBE_MAP_POSITIVE_X,
                      this.gl.TEXTURE_CUBE_MAP_NEGATIVE_Z,
                      this.gl.TEXTURE_CUBE_MAP_NEGATIVE_X,
                      this.gl.TEXTURE_CUBE_MAP_POSITIVE_Z,
                      this.gl.TEXTURE_CUBE_MAP_NEGATIVE_Y,
                    ][j];
                    this.gl.texImage2D(target, mipLevel, internalFormat, srcFormat, srcType, images[j]);
                  }
                  this.gl.generateMipmap(this.gl.TEXTURE_CUBE_MAP);
                };

                const loadedImages = [false, false, false, false, false, false];

                if (image.complete) setUpCubeMap(); // Image has loaded
                else image.addEventListener("load", () => { // Image has not loaded yet
                  setUpCubeMap();
                });
              } else {
                // Set up texture coordinate buffer

                w.textureUnit = this.textureCount++;
                this.textures.push(image);

                const setUpTexture = () => {
                  const texture = this.gl.createTexture();
                  this.gl.activeTexture(this.gl.TEXTURE0 + w.textureUnit);
                  this.gl.bindTexture(this.gl.TEXTURE_2D, texture);


                  this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
                  this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
                  this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
                  this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);

                  this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, true); // .obj file already takes account of flipped y, so do not do that.
                  this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); // Keep premultiplied texels for text, (so do not need to times by this.gl.SRC_ALPHA in blendFunc).

                  mipLevel = 0;
                  internalFormat = this.gl.RGBA;
                  srcFormat = this.gl.RGBA;
                  srcType = this.gl.UNSIGNED_BYTE;
                  this.gl.texImage2D(this.gl.TEXTURE_2D, mipLevel, internalFormat, srcFormat, srcType, image);
                  this.gl.generateMipmap(this.gl.TEXTURE_2D);
                };

                if (image.complete || image.tagName === "CANVAS") setUpTexture(); // Image has loaded
                else image.addEventListener("load", () => { // Image has not loaded yet
                  setUpTexture();
                });
              }
            }
          }
        }
      }

      if (text) {
        w.uniformLocations.worldView = this.gl.getUniformLocation(w.program, "u_worldView");
        w.uniformLocations.projection = this.gl.getUniformLocation(w.program, "u_projection");
      } else if (skybox) {
        w.uniformLocations.skybox = this.gl.getUniformLocation(w.program, "u_skybox");
        w.uniformLocations.viewDirectionProjectionInverse = this.gl.getUniformLocation(w.program, "u_viewDirectionProjectionInverse");
      } else {
        w.uniformLocations.world = this.gl.getUniformLocation(w.program, "u_world");
        w.uniformLocations.viewProjection = this.gl.getUniformLocation(w.program, "u_viewProjection");
      }
      const positionAttribLocation = this.gl.getAttribLocation(w.program, "a_position");

      // Set up position buffer
      w.buffer = this.gl.createBuffer();
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, w.buffer);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array(geometry.bufferData), this.gl.STATIC_DRAW);
      this.gl.bindVertexArray(w.vao);
      this.gl.enableVertexAttribArray(positionAttribLocation);
      size = (text || skybox) ? 2 : 3; // Text and skybox are 2d
      type = this.gl.FLOAT;
      normalise = false;
      stride = 0;
      offset = 0;
      this.gl.vertexAttribPointer(positionAttribLocation, size, type, normalise, stride, offset);

      w.uniforms.worldMatrix = m4.yawRotation(Math.PI); // y is opposite way around for models

      model.ws.push(w);
    }

    this.models.push(model);
    model.ready = true;
    model.startRendering = true;
  }


  setTextureBuffer(w, texcoordBufferData) { // Has own sub-routine since it is needed for card replacement.
    let size, type, normalise, stride, offset;

    w.texcoordBuffer = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, w.texcoordBuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, new Float32Array(texcoordBufferData), this.gl.STATIC_DRAW);
    this.gl.bindVertexArray(w.vao);
    this.gl.enableVertexAttribArray(w.texcoordAttribLocation);
    size = 2;
    type = this.gl.FLOAT;
    normalise = false;
    stride = 0;
    offset = 0;
    this.gl.vertexAttribPointer(w.texcoordAttribLocation, size, type, normalise, stride, offset);
  }


  dealCard(card, player, cardInx, animationCallback) {
    // Calculate worldMatrix from perspective of player
    card.model.setParent(player.model);

    card.model.source.reset();
    card.model.reset = false;
    this.setPlayerCardModel(card, cardInx, cardInx);
    card.model.updateWorldMatrix();
    card.model.reset = true;

    const position = card.model.worldMatrix.slice(12,15);

    // Render position from perspective of pickup pile
    card.model.setParent(card.doc.model);

    card.setAnimation(new Animation("pickup", rp.PICKUP_ANIMATION_TIME, 0, position, animation => animationCallback(animation)));
  }


  // Card goes to another player
  passCard(card, otherPlayer, newCardInx, numOfCards, animationCallback) {
    card.player = null;
    // Position when in player's hand from origin
    const startPosition = card.model.worldMatrix.slice(12,15);

    // Position when in newPlayer's hand from origin
    card.model.setParent(otherPlayer.model);
    card.model.source.reset();
    card.model.reset = false;
    this.setPlayerCardModel(card, numOfCards, newCardInx);
    card.model.updateWorldMatrix();
    card.model.reset = true;

    const endPosition = card.model.worldMatrix.slice(12, 15);

    const translation = endPosition.map((val, inx) => val - startPosition[inx]);

    // Render position from perspective of origin
    card.model.setParent(this.origin);
    card.animationPosition = startPosition;

    card.setAnimation(new Animation("passCard", rp.PASSCARD_ANIMATION_TIME, 0, translation, animation => animationCallback(animation)));
  }


  // Move card from discard pile to trick
  moveDiscardToTrick(card, trick, cardInx) {
    // Position of card relative to origin
    const position = card.model.worldMatrix.slice(12,15);

    // Set origin of position to the trick model
    for (let i=0; i<3; ++i) position[i] -= trick.model.source.translation[i];

    card.setAnimation(new Animation("trick", rp.DISCARDTOTRICK_ANIMATION_TIME, rp.DISCARDTOTRICK_ANIMATION_TIME, position));
    card.reverseAnimation("trick");
  }


  // Card stays with same player
  moveCard(card, newCardInx, animationCallback) {
    // Old position from player
    const endPosition = card.model.currentSource.translation.slice();

    // New position from player
    card.model.source.reset();
    card.model.reset = false;
    this.setPlayerCardModel(card, card.player.cards.length, newCardInx);
    card.model.updateWorldMatrix();
    card.model.reset = true;

    const startPosition = card.model.source.translation.slice();

    const translation = endPosition.map((val, inx) => val - startPosition[inx]);

    // translation goes from new to old, so reverseAnimation makes it go from old to new.
    card.setAnimation(new Animation("moveCard", rp.MOVECARD_ANIMATION_TIME, rp.MOVECARD_ANIMATION_TIME, translation, animation => animationCallback(animation)));
    card.reverseAnimation("moveCard");
  }


  removeModel(model) {
    model.toBeRemoved = true;
  }


  setPlayerCardModel(card, numOfCards, count) {
    const model = card.model;
    model.source.translation[0] += rp.CARD_DIST * Math.sin((count - (numOfCards-1)/2) * rp.ANGLE_SEPARATION);
    model.source.translation[1] += rp.DIP;
    model.source.translation[2] += -rp.CARD_DIST * Math.cos((count - (numOfCards-1)/2) * rp.ANGLE_SEPARATION);

    // Rotate card to face player. Small yaw adjustment (Math.PI/32) such that card faces show.
    model.source.rotation[0] += Math.acos(-rp.DIP/rp.CARD_DIST) // roll
    model.source.rotation[2] += -Math.atan(model.source.translation[0] / model.source.translation[2]) - Math.PI/32; // yaw

    return model;
  }

  setTrickCardModel(card, count) {
    const model = card.model;

    model.source.rotation[0] += Math.PI; // Facedown
    model.source.rotation[1] += -card.player.angle // Pitch In line with player view
    model.source.translation[1] += 0.025 + 0.05 * count; // 0.05 = depth of card

    // Variations in card placement
    model.source.rotation[1] += (card.randomness - .5) * (Math.PI / 32)
    model.source.translation[0] += (card.randomness - .5) * .4
    model.source.translation[2] += (card.randomness - .5) * .4

    return model;
  }

  setDiscardCardModel(card, count) {
    const model = card.model;

    model.source.translation[1] += 0.025 + 0.05 * count; // 0.05 = depth of card

    if (card.getAnimation()) { // Remove the 2x scaling of discard pile
      model.source.scaling[0] *= .5;
      model.source.scaling[2] *= .5;
    }

    return model;
  }

  setPickupCardModel(card, count) {
    const model = card.model;

    model.source.rotation[0] += Math.PI // Facedown
    model.source.translation[1] += 0.025 + 0.05 * count; // 0.05 = depth of card

    // Variations in card placement
    model.source.rotation[1] += (card.randomness - .5) * (Math.PI / 32)
    model.source.translation[0] += (card.randomness - .5) * .4
    model.source.translation[2] += (card.randomness - .5) * .4
  }

  setTrickModel(trick, x, z, trickCount) {

    // Tricks are arranged in a grid. These are there relative placements in this grid.
    const columnOffset = rp.TRICK_COLUMN_SEPARATION * (trickCount % rp.TRICKS_PER_ROW - (rp.TRICKS_PER_ROW-1)/2); // Offset from centre
    const rowOffset = rp.TRICK_SEPARATION_FROM_CENTRE + rp.TRICK_ROW_SEPARATION * (Math.floor(trickCount / rp.TRICKS_PER_ROW)); // Offset from side nearest discard pile

    const currentX = x * (1 + rowOffset);
    const currentZ = z * (1 + rowOffset);

    // Placing tricks on the normal of the line (0, 0) to (z, x);
    trick.model.source.translation[0] += currentX + z * columnOffset;
    trick.model.source.translation[2] += currentZ + -x * columnOffset;


    let trickCardCount = 0;
    for (const card of trick.cards) {
      this.setTrickCardModel(card, trickCardCount);
      trickCardCount++;
    }
  }


  getAllCards() {
    const cards = [];
    for (const card of this.playerCards.concat(this.docCards)) {
      if (!cards.includes(card)) cards.push(card);
    }
    return cards;
  }

  getAllDocs() {
    const docs = (this.pickupPile) ? [this.pickupPile] : [];
    for (const doc of this.tricks.concat(this.discards)) {
      if (!docs.includes(doc)) docs.push(doc);
    }
    return docs;
  }

  async render() {
    if (this.gl === null) return null;

    const pickingProgram = (await this.programs)[3];

    // Picking framebuffer

    const pickingWorldMatrixUniformLocation = this.gl.getUniformLocation(pickingProgram, "u_world");
    const pickingViewProjectionMatrixUniformLocation = this.gl.getUniformLocation(pickingProgram, "u_viewProjection");
    const pickingIdUniformLocation = this.gl.getUniformLocation(pickingProgram, "u_id");
    
    const pickingTexture = this.gl.createTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, pickingTexture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.NEAREST);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.NEAREST);

    const pickingRenderbuffer = this.gl.createRenderbuffer();
    this.gl.bindRenderbuffer(this.gl.RENDERBUFFER, pickingRenderbuffer);

    const pickingFramebuffer = this.gl.createFramebuffer();
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, pickingFramebuffer);

    const textureAttachmentPoint = this.gl.COLOR_ATTACHMENT0;
    const renderbufferAttachmentPoint = this.gl.DEPTH_ATTACHMENT;
    const level = 0;
    this.gl.framebufferTexture2D(this.gl.FRAMEBUFFER, textureAttachmentPoint, this.gl.TEXTURE_2D, pickingTexture, level);
    this.gl.framebufferRenderbuffer(this.gl.FRAMEBUFFER, renderbufferAttachmentPoint, this.gl.RENDERBUFFER, pickingRenderbuffer);

    // Set framebuffer sizes (1 by 1)
    
    this.gl.activeTexture(this.gl.TEXTURE0 + 0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, pickingTexture);
    const internalFormat = this.gl.RGBA;
    const width = 1;
    const height = 1;
    const border = 0;
    const srcFormat = this.gl.RGBA;
    const srcType = this.gl.UNSIGNED_BYTE;
    const image = null;
    this.gl.texImage2D(this.gl.TEXTURE_2D, level, internalFormat, width, height, border, srcFormat, srcType, image);

    this.gl.bindRenderbuffer(this.gl.RENDERBUFFER, pickingRenderbuffer);
    this.gl.renderbufferStorage(this.gl.RENDERBUFFER, this.gl.DEPTH_COMPONENT16, width, height);

    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);

    let then = 0;
    let dist = 0;
    const fovY = 9*Math.PI/24;
    const near = 1;
    const far = 10000;

    const draw = now =>  {
      const timeDelta = now - then;
      then = now;

      dist += timeDelta * 0.0001;

      // Reset TRS and Handle animations
      for (const card of this.getAllCards()) {
        if (card.model.reset) card.model.source.reset();

        card.model.source.scaling = [1.3, 1, 1.3];

        card.animate();
      }

      for (const doc of this.getAllDocs()) {
        doc.model.source.reset();
      }


      // Set the camera angles due to player dragging the screen.
      if (this.dragging) {
        this.deltaX = (this.mouseX - this.mouseXClick) * this.draggingSensitivity;
        this.deltaY = (this.mouseY - this.mouseYClick) * this.draggingSensitivity;
        this.deltaCameraPitch = this.deltaX/this.canvas.width;
        this.deltaCameraRoll = this.deltaY/this.canvas.height;
      }
      const cameraPitch = this.cameraPitch + this.deltaCameraPitch;
      const cameraRoll = this.cameraRoll + this.deltaCameraRoll;

      // Set up cameraMatrix and card translations
      let cameraMatrix = m4.identity();
      for (const player of this.players) {
        let playerCameraMatrix = m4.lookAt(player.position, [0, -2, 2]);
        if (player.mainPlayer) {
          const x = Math.cos(cameraPitch) * Math.cos(cameraRoll) + player.position[0];
          const y = Math.sin(cameraRoll) + player.position[1];
          const z = -Math.sin(cameraPitch) * Math.cos(cameraRoll) + player.position[2];

          playerCameraMatrix = m4.lookAt(player.position, [x, y, z]);
        }
        player.model.localMatrix = playerCameraMatrix;
        if (player.mainPlayer) cameraMatrix = playerCameraMatrix;

        // Set up cards in a circle around player.
        const numOfCards = player.cards.length;
        let cardCount = 0;
        for (const card of player.cards) {
          if (card.model.parentNode === player.model) {
            this.setPlayerCardModel(card, numOfCards, cardCount);
          }
          cardCount++;
        }

        // Set up tricks in front of players (on table)
        const numOfTricks = player.tricks.length;

        // x and z of front centre point of tricks (on side of discard pile)
        const x = player.position[0] * 0.4;
        const z = player.position[2] * 0.4;

        let trickCount = 0;
        for (const trick of player.tricks) {
          this.setTrickModel(trick, x, z, trickCount);
          trickCount++;
        }

        // Set up discard piles infront of players
        player.discard.model.source.translation[0] += player.position[0] * 0.3;
        player.discard.model.source.translation[1] += 0;
        player.discard.model.source.translation[2] += player.position[2] * 0.3;

        player.discard.model.source.rotation[1] += player.angle;

        player.discard.model.source.scaling[0] *= 2;
        player.discard.model.source.scaling[2] *= 2;

        let discardCardCount = 0;
        for (const card of player.discard.cards) {
          this.setDiscardCardModel(card, discardCardCount)
          discardCardCount++;
        }
      }


      // Current viewing frustum with zoom applied:
      const aspect = this.gl.canvas.clientWidth / this.gl.canvas.clientHeight;
      const top = Math.tan(fovY * 0.5) * near / this.zoom;
      const bottom = -top;
      const right = aspect * top;
      const left = -right;
      const frustumWidth = Math.abs(right - left);
      const frustumHeight = Math.abs(top - bottom);

      // Set up viewProjectionMatrix
      const viewMatrix = m4.inverse(cameraMatrix);
      // const projectionMatrix = m4.perspective(fovY, aspect, near, far); // For zero zoom.
      const projectionMatrix = m4.frustum(
        left,
        right,
        bottom,
        top,
        near,
        far,
      );
      const viewProjectionMatrix = m4.multiply(projectionMatrix, viewMatrix);


      // Update card source matrices for pickup pile
      if (this.pickupPile) { 
        let pickupPileCardCount = 0;
        for (const card of this.pickupPile.cards) {
          this.setPickupCardModel(card, pickupPileCardCount);
          pickupPileCardCount++;
        }
      }

      // gl.useProgram/gl.bindVertexArray is not necessary when it is already in use.
      let previousProgram = null;
      let previousVao = null;

      // Prepare frustum for picking framebuffer

      // One pixel viewing frustum:
      const pixelXRatio = this.mouseX / this.gl.canvas.clientWidth; // How far along it is relative to width. Range: 0->1.
      const pixelYRatio = 1 - (this.mouseY + 1) / this.gl.canvas.clientHeight;
      const onePixelXRatio = 1 / this.gl.canvas.clientWidth;
      const onePixelYRatio = 1 / this.gl.canvas.clientHeight;

      const leftOfPixel = left + pixelXRatio * frustumWidth;
      const bottomOfPixel = bottom + pixelYRatio * frustumHeight;

      // Set up picking viewProjectionMatrix
      const pickingProjectionMatrix = m4.frustum(
        leftOfPixel,
        leftOfPixel + frustumWidth*onePixelXRatio,
        bottomOfPixel,
        bottomOfPixel + frustumHeight*onePixelYRatio,
        near,
        far,
      );
      const pickingViewProjectionMatrix = m4.multiply(pickingProjectionMatrix, viewMatrix);


      // Draw cards to picking framebuffer
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, pickingFramebuffer);

      this.gl.viewport(0, 0, 1, 1);
      this.gl.enable(this.gl.CULL_FACE);
      this.gl.cullFace(this.gl.BACK);
      this.gl.enable(this.gl.DEPTH_TEST);
      this.gl.depthMask(true);
      this.gl.depthFunc(this.gl.LESS);
      this.gl.disable(this.gl.BLEND);

      this.gl.clearColor(0, 0, 0, 0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);

      const allCards = this.getAllCards();

      this.gl.useProgram(pickingProgram);
      for (const card of allCards) {
        const model = card.model;
        if (model.ready && model.rendering) {
          for (const w of model.ws) {
            if (w.vao !== previousVao) {
              this.gl.bindVertexArray(w.vao);
              previousVao = w.vao;
            }

            const worldMatrix = m4.multiply(model.worldMatrix, w.uniforms.worldMatrix);

            this.gl.uniformMatrix4fv(pickingWorldMatrixUniformLocation, false, worldMatrix);
            this.gl.uniformMatrix4fv(pickingViewProjectionMatrixUniformLocation, false, pickingViewProjectionMatrix);
            this.gl.uniform4fv(pickingIdUniformLocation, [
              ((card.id >> 0) & 255) / 255, // bits 0-7
              ((card.id >> 8) & 255) / 255, // bits 8-15
              ((card.id >> 16) & 255) / 255, // bits 16-23
              ((card.id >> 24) & 255) / 255, // bits 24-31
            ]); // Expects values from 0->1

            let primitiveType = this.gl.TRIANGLES;
            let offset = 0;
            this.gl.drawArrays(primitiveType, offset, w.count);
          }
        }
      }

      // Calculate id
      const data = new Uint8Array(4);
      this.gl.readPixels(
        0, // x = 0  as it is a one pixel viewing frustum
        0, // y = 0 -^
        1, // width
        1, // height
        this.gl.RGBA, // format
        this.gl.UNSIGNED_BYTE, // type
        data); // Returns value 0->255
      const oldID = this.currentID;
      this.currentID = data.reduce((acc, cur, inx) => acc + (cur << inx*8), 0);

      // Mouse is no longer on the canvas
      if (!this.canvas.matches(":hover")) {
        const oldCard = allCards.find(val => val.id === oldID);
        const newCard = allCards.find(val => val.id === this.currentID);

        this.canvas.setAttribute("title", "");
        this.mouseX = -1;
        this.mouseY = -1;
      }

      // Card hovered over has changed, so reverse "up" animation on new & old card (if they exist).
      if (this.currentID !== oldID) {
        const oldCard = allCards.find(val => val.id === oldID);
        const newCard = allCards.find(val => val.id === this.currentID);

        this.canvas.setAttribute("title", (newCard) ? newCard.type : "");

        if (oldCard && oldCard.player && oldCard.player.mainPlayer) oldCard.reverseAnimation("up");
        if (newCard && newCard.player && newCard.player.mainPlayer) newCard.reverseAnimation("up");
      }

      // Card has been hovered on for at least two frames. Therefore, start an "up" animation.
      if (!this.dragging && this.currentID && this.currentID === oldID && this.canvas.matches(":hover")) {
        const card = allCards.find(val => val.id === this.currentID);

        if (card.player && card.player.mainPlayer && !card.doc) {
          card.setAnimation(new Animation("up", rp.UP_ANIMATION_TIME));

          this.canvas.style.cursor = "pointer";
        }
      } else {
        this.canvas.style.cursor = "default";
      }

      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);

      // Calculate light position
      const mainPlayer = this.players.find(player => player.mainPlayer);
      if (mainPlayer) {
        this.lightPosition = mainPlayer.position.slice();
        const vec = v3.normalise(mainPlayer.position);

        this.lightPosition[0] -= vec[0] * rp.CARD_DIST/3;
        this.lightPosition[2] -= vec[1] * rp.CARD_DIST/3;
      } else {
        this.lightPosition = [0, 0, 0];
      }

      // Prepare to draw to canvas
      this.origin.updateWorldMatrix();
      this.resizeCanvas()
      this.gl.clearColor(230/255, 230/255, 250/255, 1); // lavender
      // this.gl.clearColor(240/255, 248/255, 1, 1); // alice blue
      this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT);
      this.gl.viewport(0, 0, this.gl.canvas.width, this.gl.canvas.height);

      // Draw opaque models to canvas
      for (const model of this.models) {
        if (model.toBeRemoved && this.models.includes(model)) { // Remove removed models
          this.models.splice(this.models.indexOf(model), 1);
        } else if (model.ready && model.rendering && model.type !== "text") {
          this.gl.enable(this.gl.CULL_FACE);
          this.gl.cullFace(this.gl.BACK);
          this.gl.enable(this.gl.DEPTH_TEST);
          this.gl.depthMask(true);
          this.gl.depthFunc(this.gl.LESS);
          this.gl.disable(this.gl.BLEND);

          for (const w of model.ws) {
            if (w.program !== previousProgram) {
              this.gl.useProgram(w.program);
              previousProgram = w.program;
            }
            if (w.vao !== previousVao) {
              this.gl.bindVertexArray(w.vao);
              previousVao = w.vao;
            }


            let worldMatrix = m4.multiply(model.worldMatrix, w.uniforms.worldMatrix);
            if (model.type === "player") {
              if (model.parentObj.mainPlayer) continue; // No head for main player
              
              // Adjust player head model
              const vec = v3.normalise(model.parentObj.position);
              worldMatrix = m4.translate(worldMatrix, ...vec.map(val => -val*rp.CARD_DIST/3));
              worldMatrix = m4.translate(worldMatrix, 0, -rp.CARD_DIST/3, 0);
              worldMatrix = m4.multiply(worldMatrix, m4.rollRotation(Math.PI));

              worldMatrix = m4.multiply(worldMatrix, m4.scaling(.15, .15, .15));

              // Set up location for display name text
              const worldViewMatrix = m4.multiply(viewMatrix, m4.translate(worldMatrix, vec[0]*rp.CARD_DIST/6, -rp.CARD_DIST/5, vec[2]*rp.CARD_DIST/6));
              model.parentObj.displayName.position = worldViewMatrix.slice(12, 15);
            } else if (model.type === "table") {
              // Adjust table model
              worldMatrix = m4.multiply(worldMatrix, m4.scaling(1.2, 1.2, 1.2));
              worldMatrix = m4.multiply(worldMatrix, m4.rollRotation(Math.PI));
            }

            this.gl.uniformMatrix4fv(w.uniformLocations.viewProjection, false, viewProjectionMatrix);
            this.gl.uniformMatrix4fv(w.uniformLocations.world, false, worldMatrix);

            if (w.uniformLocations.image) this.gl.uniform1i(w.uniformLocations.image, w.textureUnit);
            if (w.uniformLocations.colour) this.gl.uniform4fv(w.uniformLocations.colour, w.uniforms.colour);
            if (w.uniformLocations.cameraPosition) this.gl.uniform3fv(w.uniformLocations.cameraPosition, this.cameraPosition);
            if (w.uniformLocations.lightPosition) this.gl.uniform3fv(w.uniformLocations.lightPosition, this.lightPosition);
            if (w.uniformLocations.glossy) this.gl.uniform1f(w.uniformLocations.glossy, (model.type === "player") ? 0 : 0.5);

            let primitiveType = this.gl.TRIANGLES;
            let offset = 0;
            this.gl.drawArrays(primitiveType, offset, w.count);
          }

          model.copySource();
        }

        if (model.startRendering) model.rendering = true;
      }

      // Draw skybox
      if (this.skybox && this.skybox.model.ready && this.skybox.model.rendering) {
        this.gl.disable(this.gl.CULL_FACE);
        this.gl.enable(this.gl.DEPTH_TEST);
        this.gl.depthMask(false);
        this.gl.depthFunc(this.gl.LEQUAL); // z set to 1.0 (such that it is in the background)
        this.gl.disable(this.gl.BLEND);

        const model = this.skybox.model;
        const w = model.ws[0];

        this.gl.useProgram(w.program);
        this.gl.bindVertexArray(w.vao);

        const directionViewMatrix = viewMatrix.slice();
        directionViewMatrix[12] = 0;
        directionViewMatrix[13] = 0;
        directionViewMatrix[14] = 0;

        const viewDirectionProjectionInverseMatrix = m4.inverse(m4.multiply(projectionMatrix, directionViewMatrix));

        this.gl.uniformMatrix4fv(w.uniformLocations.viewDirectionProjectionInverse, false, viewDirectionProjectionInverseMatrix);

        this.gl.uniform1i(w.uniformLocations.skybox, w.textureUnit);

        let primitiveType = this.gl.TRIANGLES;
        let offset = 0;
        this.gl.drawArrays(primitiveType, offset, w.count);

        model.copySource();
      }

      // Draw transparent models to canvas
      for (const model of this.models) {
        if (model.ready && model.rendering && model.type === "text") {
          this.gl.disable(this.gl.CULL_FACE);
          this.gl.enable(this.gl.DEPTH_TEST);
          this.gl.depthMask(false);
          this.gl.depthFunc(this.gl.LESS);
          this.gl.enable(this.gl.BLEND);
          this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA);

          for (const w of model.ws) {
            if (w.program !== previousProgram) {
              this.gl.useProgram(w.program);
              previousProgram = w.program;
            }
            if (w.vao !== previousVao) {
              this.gl.bindVertexArray(w.vao);
              previousVao = w.vao;
            }

            let worldViewMatrix = m4.scaling(model.parentObj.texture.width, model.parentObj.texture.height, 1);
            worldViewMatrix = m4.multiply(worldViewMatrix, m4.scaling(0.1, 0.1, 1)); // Make the text proportions fit with the scales
            worldViewMatrix = m4.multiply(worldViewMatrix, m4.rollRotation(Math.PI));

            if (this.players.map(player => player.displayName.model).includes(model)) {
              if (this.players.find(player => player.displayName.model === model).mainPlayer) continue; // No name text for main player
              worldViewMatrix = m4.translate(worldViewMatrix, ...model.parentObj.position);
            }

            this.gl.uniformMatrix4fv(w.uniformLocations.projection, false, projectionMatrix);
            this.gl.uniformMatrix4fv(w.uniformLocations.worldView, false, worldViewMatrix);

            this.gl.uniform1i(w.uniformLocations.image, w.textureUnit);

            let primitiveType = this.gl.TRIANGLES;
            let offset = 0;
            this.gl.drawArrays(primitiveType, offset, w.count);
          }

          model.copySource();
        }
      }

      if (this.active) requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  resizeCanvas() {
    const style = getComputedStyle(this.canvas);
    if (this.gl.canvas.width !== this.canvas.width || this.gl.canvas.height !== this.canvas.height || this.canvas.width !== parseInt(style.width) || this.canvas.height !== parseInt(style.height)) {
      this.canvas.width = parseInt(style.width) * Math.min(2, window.devicePixelRatio);
      this.canvas.height = parseInt(style.height) * Math.min(2, window.devicePixelRatio);

      this.gl.canvas.width = this.canvas.width;
      this.gl.canvas.height = this.canvas.height;
    }
  }

  createShader(type, source) {
    const shader = this.gl.createShader(type);
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    const success = this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS);

    if (success) return shader;
    else {
      console.warn(this.gl.getShaderInfoLog(shader));
      this.gl.deleteShader(shader);
    }
  }

  createProgram(vs, fs) {
    const program = this.gl.createProgram();
    this.gl.attachShader(program, vs);
    this.gl.attachShader(program, fs);
    this.gl.linkProgram(program);
    const success = this.gl.getProgramParameter(program, this.gl.LINK_STATUS);

    if (success) return program;
    else {
      console.warn(this.gl.getProgramInfoLog(program));
      this.gl.deleteProgram(program);
    }
  }
}

export {rp};
export default Scene;
