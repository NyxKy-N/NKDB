PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lan_keys(account TEXT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE, secret TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS identities(provider TEXT, subject TEXT, account TEXT REFERENCES accounts ON DELETE CASCADE,
  PRIMARY KEY(provider,subject), UNIQUE(account,provider));
CREATE TABLE IF NOT EXISTS devices(account TEXT REFERENCES accounts ON DELETE CASCADE, id TEXT, pub TEXT, name TEXT, os TEXT,
 provider TEXT, status TEXT CHECK(status IN ('pending','trusted','revoked')), created INTEGER, approved INTEGER, seen INTEGER,
 PRIMARY KEY(account,id));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, account TEXT, device TEXT, provider TEXT, expires INTEGER, untilAt INTEGER,
 FOREIGN KEY(account,device) REFERENCES devices ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS nonces(token TEXT REFERENCES sessions ON DELETE CASCADE,nonce TEXT,expires INTEGER,PRIMARY KEY(token,nonce));
