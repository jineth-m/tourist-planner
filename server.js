const express = require("express");
const sqlite3 = require("sqlite3").verbose();

const app = express();
app.use(express.json());
app.use(express.static("public"));

const db = new sqlite3.Database("./database.db");

// ================= DATABASE SETUP =================
db.serialize(() => {

    // USERS TABLE
    db.run(`
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password TEXT,
        role TEXT DEFAULT 'user'
    )`);

    // LOCATIONS TABLE
   db.run(`
    CREATE TABLE IF NOT EXISTS locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        description TEXT,
        image TEXT,
        map_link TEXT,
        lat REAL,
        lng REAL,
        duration INTEGER   -- minutes to spend
    )`);

    // PLANS TABLE
    db.run(`
    CREATE TABLE IF NOT EXISTS plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        data TEXT
    )
    `);

    // PLAN-LOCATIONS TABLE
    db.run(`
    CREATE TABLE IF NOT EXISTS plan_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        plan_id INTEGER,
        location_id INTEGER
    )`);

    // DEFAULT ADMIN
    db.run(`
    INSERT INTO users (username,password,role)
    SELECT 'admin','1234','admin'
    WHERE NOT EXISTS (SELECT 1 FROM users WHERE username='admin')
    `);

});

// ================= AUTH =================

// SIGNUP
app.post("/signup", (req,res)=>{
    const { username, password } = req.body;

    db.run(
        "INSERT INTO users (username,password,role) VALUES (?,?,?)",
        [username, password, "user"],
        function(err){
            if(err){
                return res.json({ success:false, message:"Username already exists" });
            }
            res.json({ success:true });
        }
    );
});

// LOGIN
app.post("/login", (req, res) => {
    const { username, password } = req.body;

    db.get(
        "SELECT * FROM users WHERE username=? AND password=?",
        [username, password],
        (err, row) => {
            if (row) {
                res.json({ success: true, user: row });
            } else {
                res.json({ success: false });
            }
        }
    );
});

// ================= LOCATIONS =================

// GET ALL LOCATIONS
app.get("/locations", (req, res) => {
    db.all("SELECT * FROM locations", [], (err, rows) => {
        res.json(rows);
    });
});

// ADD LOCATION (ADMIN)
app.post("/locations", (req, res) => {
    const { name, description, image, map_link, lat, lng, duration } = req.body;

    db.run(`
        INSERT INTO locations (name,description,image,map_link,lat,lng,duration)
        VALUES (?,?,?,?,?,?,?)
    `,
    [name, description, image, map_link, lat, lng, duration],
    (err) => {
        if (err) {
            console.error(err);
            res.json({ success: false });
        } else {
            res.json({ success: true });
        }
    });
});

// ================= USERS (ADMIN) =================

// GET ALL USERS
app.get("/users", (req, res) => {
    db.all("SELECT id, username, role FROM users", [], (err, rows) => {
        res.json(rows);
    });
});

// ================= PLANS =================

// CREATE PLAN
app.post("/plans", (req, res) => {
    const { user_id, name, locations } = req.body;

    db.run(
        "INSERT INTO plans (user_id,name) VALUES (?,?)",
        [user_id, name],
        function () {
            const planId = this.lastID;

            locations.forEach(loc => {
                db.run(
                    "INSERT INTO plan_locations (plan_id,location_id) VALUES (?,?)",
                    [planId, loc]
                );
            });

            res.json({ success: true });
        }
    );
});

// GET USER PLANS
app.get("/plans/:userId", (req, res) => {
    db.all(
        "SELECT * FROM plans WHERE user_id=?",
        [req.params.userId],
        (err, rows) => {
            res.json(rows);
        }
    );
});

// OPTIONAL: GET PLAN DETAILS (ADVANCED)
app.get("/planDetails/:planId", (req, res) => {
    db.all(`
    SELECT locations.*
    FROM plan_locations
    JOIN locations ON locations.id = plan_locations.location_id
    WHERE plan_locations.plan_id = ?
    `, [req.params.planId], (err, rows) => {
        res.json(rows);
    });
});

// ================= SERVER =================
app.listen(3000, () => {
    console.log("Server running at http://localhost:3000");
});

// DELETE LOCATION
app.delete("/locations/:id", (req, res) => {
    db.run("DELETE FROM locations WHERE id=?", [req.params.id], function(err){
        res.json({ success: true });
    });
});

// UPDATE LOCATION
app.put("/locations/:id", (req, res) => {
    const { name, description, image, map_link, lat, lng, duration } = req.body;

    db.run(`
        UPDATE locations
        SET name=?, description=?, image=?, map_link=?, lat=?, lng=?, duration=?
        WHERE id=?
    `,
    [name, description, image, map_link, lat, lng, duration, req.params.id],
    function(err){
        if(err){
            console.error(err);
            res.json({ success:false });
        } else {
            res.json({ success:true });
        }
    });
});

function distance(lat1, lon1, lat2, lon2) {
    const R = 6371; // km
    const dLat = (lat2-lat1) * Math.PI/180;
    const dLon = (lon2-lon1) * Math.PI/180;

    const a =
        Math.sin(dLat/2) * Math.sin(dLat/2) +
        Math.cos(lat1*Math.PI/180) *
        Math.cos(lat2*Math.PI/180) *
        Math.sin(dLon/2) * Math.sin(dLon/2);

    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}


app.post("/optimize", (req, res) => {

    const locations = req.body.locations;

    if (locations.length === 0) return res.json([]);

    let ordered = [locations[0]];
    let remaining = locations.slice(1);

    while (remaining.length) {

        let last = ordered[ordered.length - 1];

        let nearestIndex = 0;
        let minDist = Infinity;

        remaining.forEach((loc, i) => {
            let d = distance(last.lat, last.lng, loc.lat, loc.lng);
            if (d < minDist) {
                minDist = d;
                nearestIndex = i;
            }
        });

        ordered.push(remaining[nearestIndex]);
        remaining.splice(nearestIndex, 1);
    }

    res.json(ordered);
});

app.post("/savePlan", (req, res) => {

    console.log("BODY:", req.body);  // 🔥 ADD THIS

    const { user_id, plan } = req.body || {};

    console.log("USER:", user_id);
    console.log("PLAN:", plan);

    if(!user_id || !plan){
        return res.json({ success:false, message:"Missing data" });
    }

    db.run(
        "INSERT INTO plans (user_id, data) VALUES (?,?)",
        [user_id, JSON.stringify(plan)],
        function(err){
            if(err){
                console.error(err);
                return res.json({ success:false });
            }
            res.json({ success:true });
        }
    );
});

// 🔁 CHANGE ROLE (make admin / remove admin)
app.put("/users/:id/role", (req, res) => {
    const { role } = req.body; // "admin" or "user"

    db.run(
        "UPDATE users SET role=? WHERE id=?",
        [role, req.params.id],
        function(err){
            if(err){
                console.error(err);
                return res.json({ success:false });
            }
            res.json({ success:true });
        }
    );
});

// ❌ DELETE USER
app.delete("/users/:id", (req, res) => {

    // delete user's plans first (optional but recommended)
    db.run("DELETE FROM plans WHERE user_id=?", [req.params.id]);

    db.run("DELETE FROM users WHERE id=?", [req.params.id], function(err){
        if(err){
            console.error(err);
            return res.json({ success:false });
        }
        res.json({ success:true });
    });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Server running on " + PORT));