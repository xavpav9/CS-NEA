import { Client, Pool } from "pg";
import bcrypt from "bcrypt";

const SQL = `
DROP TABLE IF EXISTS GameUsers;
DROP TABLE IF EXISTS Users;
DROP TABLE IF EXISTS Games;

CREATE TABLE Users (
  user_id BIGSERIAL PRIMARY KEY,
  name VARCHAR(40),
  email VARCHAR(40),
  password VARCHAR(80),

  games_played INT DEFAULT 0,
  games_won INT DEFAULT 0,
  hands_played INT DEFAULT 0,
  hands_won INT DEFAULT 0
);

CREATE TABLE Games (
  game_id BIGSERIAL PRIMARY KEY,
  max_player_count INT,
  current_player_turn INT,
  start_datetime TIMESTAMP
);

CREATE TABLE GameUsers (
  game_user_id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES Users(user_id),
  game_id BIGINT REFERENCES Games(game_id),
  name VARCHAR(40),
  player_location INT,
  in_use BOOL
);
`
const INSERT_USERS = `
INSERT INTO Users (name, email, password)
VALUES 
  ('NotLoggedIn', '', ''),
  ('Alice', 'alice@gmail.com', $1),
  ('Bob', 'bob@hotmail.com', $1),
  ('Caleb', 'caleb@yahoo.com', $1);
`;

const pool = new Pool({
  /*
  user: "postgres",
  password: "postgres",
  host: "localhost",
  port: 5432,
  database: "mydb",
  */
  connectionString: "postgresql://postgres:postgres@localhost:5432/hearts_db",
});

async function seedDatabase() {
  console.log("seeding database...")
  const client = new Client({
    connectionString: "postgresql://postgres:postgres@localhost:5432/hearts_db",
  });

  const password = await bcrypt.hash("123412341234", 1);

  await client.connect();
  await client.query(SQL);
  await client.query(INSERT_USERS, [password]);
  await client.end();
  console.log("...database seeded");
}

async function queryDatabase(query, parameters=[]) {
  let res = false;
  try {
    res = await pool.query(query, parameters);
  } catch (err) {
    console.log(err);
  } finally {
    return res;
  }
}

export { seedDatabase, queryDatabase, };
