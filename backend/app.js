import express from "express"
import cors from "cors"
import bcrypt from "bcrypt"
import jwt from "jsonwebtoken"
import dotenv from "dotenv"
import midtransClient from "midtrans-client"
import { db } from "./db.js"

dotenv.config()

const app = express()
app.use(cors())
app.use(express.json())

const snap = new midtransClient.Snap({
  isProduction:false,
  serverKey:process.env.MIDTRANS_SERVER_KEY
})

const PORT = process.env.PORT || 3000

// ================= AUTH =================

app.post("/api/register", async (req,res)=>{
  const hash = await bcrypt.hash(req.body.password,10)

  await db.query(
    "INSERT INTO users (email,password) VALUES (?,?)",
    [req.body.email, hash]
  )

  res.json({msg:"register sukses"})
})

app.post("/api/login", async (req,res)=>{
  const [rows] = await db.query(
    "SELECT * FROM users WHERE email=?",
    [req.body.email]
  )

  if(!rows.length) return res.sendStatus(401)

  const valid = await bcrypt.compare(req.body.password, rows[0].password)
  if(!valid) return res.sendStatus(401)

  const token = jwt.sign({ id: rows[0].id }, process.env.JWT_SECRET)

  res.json({ token, user: rows[0] })
})

// ================= BOT =================

function auth(req,res,next){
  const token = req.headers.authorization
  if(!token) return res.sendStatus(401)

  try{
    req.user = jwt.verify(token,process.env.JWT_SECRET)
    next()
  }catch{
    res.sendStatus(403)
  }
}

app.post("/api/bot/create", auth, async (req,res)=>{
  await db.query(
    "INSERT INTO bots (user_id,name,prompt) VALUES (?,?,?)",
    [req.user.id, req.body.name, req.body.prompt]
  )
  res.json({msg:"bot dibuat"})
})

app.get("/api/bot", auth, async (req,res)=>{
  const [rows] = await db.query(
    "SELECT * FROM bots WHERE user_id=?",
    [req.user.id]
  )
  res.json(rows)
})

app.get("/api/bot/:id", async (req,res)=>{
  const [rows] = await db.query(
    "SELECT * FROM bots WHERE id=?",
    [req.params.id]
  )
  res.json(rows[0])
})

app.post("/api/bot/update", async (req,res)=>{
  const { id,name,prompt,auto_reply,delay } = req.body

  await db.query(
    "UPDATE bots SET name=?,prompt=?,auto_reply=?,delay=? WHERE id=?",
    [name,prompt,auto_reply,delay,id]
  )

  res.json({msg:"updated"})
})

// ================= CHAT =================

app.post("/api/chat", async (req,res)=>{

  const { bot_id, message } = req.body

  const [bot] = await db.query("SELECT * FROM bots WHERE id=?", [bot_id])
  const b = bot[0]

  if(!b.auto_reply){
    return res.json({ reply:"Bot OFF" })
  }

  await new Promise(r=>setTimeout(r,b.delay*1000))

  let reply = `Halo kak dari ${b.name}`

  if(message.toLowerCase().includes("harga")){
    reply = "Harga cuma 199rb 🔥 Mau order?"
  }

  res.json({ reply })
})

// ================= PAYMENT =================

app.post("/api/pay", async (req,res)=>{

  const order_id = "ORDER-"+Date.now()

  const trx = await snap.createTransaction({
    transaction_details:{
      order_id,
      gross_amount:99000
    }
  })

  await db.query(
    "INSERT INTO transactions (user_id,order_id,amount,status) VALUES (?,?,?,?)",
    [req.body.user_id,order_id,99000,"pending"]
  )

  res.json({ token: trx.token })
})

app.post("/api/payment-callback", async (req,res)=>{

  const { order_id, transaction_status } = req.body

  if(transaction_status === "settlement"){

    const [trx] = await db.query(
      "SELECT * FROM transactions WHERE order_id=?",
      [order_id]
    )

    await db.query(
      "UPDATE users SET plan='PRO' WHERE id=?",
      [trx[0].user_id]
    )
  }

  res.send("OK")
})

app.get("/",(req,res)=>res.send("API RUNNING"))

app.listen(PORT,()=>console.log("RUNNING"))