CREATE TABLE tua_demo_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  snapshot TEXT NOT NULL
);
