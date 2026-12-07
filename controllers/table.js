class Player {
  constructor(ws, uuid, name) {
    this.ws = ws; // ws=false means it is a bot
    this.uuid = uuid;
    this.name = name;
  }

  send(message) {
    if (this.ws) this.ws.send(message);
  }
}

class Table {
  constructor(id) {
    this.id = id;
    this.players = [];
    this.playerLeftCount = 0; // Number of players who have left the table to join the game (with same id).
    this.ready = false; // Whether the table is currently being sent to a game

    Table.tables[id] = this;
  }

  static tables = {};

  addPlayer(ws, name) {
    if (this.players.map(player => player.ws).includes(ws)) return false;
    else {
      const player = new Player(ws, crypto.randomUUID(), name);
      this.players.push(player);
      return player;
    }
  }

  addBot(name) {
    const bot = new Player(false, crypto.randomUUID(), name);
    this.players.push(bot);
    return bot;
  }

  removePlayer(ws) {
    if (this.players.map(player => player.ws).includes(ws)) {
      this.players.splice(this.players.map(player => player.ws).indexOf(ws), 1);
      return true;
    } else return false;
  }

  removeBot(uuid) {
    if (this.getBots().map(bot => bot.uuid).includes(uuid)) {
      this.players.splice(this.getBots().map(bot => bot.uuid).indexOf(uuid), 1);
      return true;
    } else return false;
  }

  getPlayer(ws) {
    const player = this.players.find(player => player.ws === ws);
    return (player) ? player : false;
  }

  getPlayers() {
    return this.players.filter(player => player.ws); // For bots, ws=false.
  }

  getBots() {
    return this.players.filter(player => !player.ws); // For bots, ws=false.
  }

  delete() {
    delete Table.tables[this.id];
  }

  static getPlayers(tableID) {
    const table = Table.tables[tableID];
    return (table) ? table.players : [];
  }
}

export default Table;
