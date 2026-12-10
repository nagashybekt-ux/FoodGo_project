require('dotenv').config();
const express = require('express');
const path = require('path');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);

function auth(req,res,next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Сначала войдите в аккаунт.' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Сессия недействительна. Войдите снова.' });
  }
}

function admin(req,res,next) {
  // Для учебного проекта CRUD блюд доступен любому вошедшему пользователю.
  next();
}

app.post('/api/auth/register', asyncRoute(async (req,res) => {
  const { name,email,password } = req.body;
  if (!name?.trim() || !email?.trim() || !password) return res.status(400).json({error:'Заполните все поля.'});
  if (password.length < 6) return res.status(400).json({error:'Пароль должен содержать минимум 6 символов.'});
  const hash = await bcrypt.hash(password,10);
  try {
    const result = await pool.query(
      'INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email',
      [name.trim(),email.trim().toLowerCase(),hash]
    );
    const user = result.rows[0];
    const token = jwt.sign({id:user.id,name:user.name,email:user.email},process.env.JWT_SECRET,{expiresIn:'7d'});
    res.status(201).json({message:'Аккаунт создан.',user,token});
  } catch(e) {
    if (e.code === '23505') return res.status(409).json({error:'Этот email уже зарегистрирован.'});
    throw e;
  }
}));

app.post('/api/auth/login', asyncRoute(async (req,res) => {
  const { email,password } = req.body;
  if (!email || !password) return res.status(400).json({error:'Введите email и пароль.'});
  const result = await pool.query('SELECT * FROM users WHERE email=$1',[email.trim().toLowerCase()]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({error:'Неверный email или пароль.'});
  const token = jwt.sign({id:user.id,name:user.name,email:user.email},process.env.JWT_SECRET,{expiresIn:'7d'});
  res.json({message:'Вход выполнен.',user:{id:user.id,name:user.name,email:user.email},token});
}));

app.get('/api/restaurants', asyncRoute(async (req,res) => {
  const result = await pool.query('SELECT * FROM restaurants ORDER BY id');
  res.json(result.rows);
}));

app.get('/api/dishes', asyncRoute(async (req,res) => {
  const result = await pool.query(`
    SELECT d.*, r.name AS restaurant_name
    FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE d.available=true ORDER BY d.id
  `);
  res.json(result.rows);
}));

app.get('/api/dishes/:id', asyncRoute(async (req,res) => {
  const result = await pool.query('SELECT * FROM dishes WHERE id=$1',[req.params.id]);
  if (!result.rowCount) return res.status(404).json({error:'Блюдо не найдено.'});
  res.json(result.rows[0]);
}));

app.post('/api/dishes', auth, admin, asyncRoute(async (req,res) => {
  const {restaurant_id,name,description,price} = req.body;
  if (!restaurant_id || !name?.trim() || price === undefined || price === '' || Number(price) < 0)
    return res.status(400).json({error:'Укажите ресторан, название и корректную цену.'});
  const result = await pool.query(
    'INSERT INTO dishes(restaurant_id,name,description,price) VALUES($1,$2,$3,$4) RETURNING *',
    [restaurant_id,name.trim(),description || '',Number(price)]
  );
  res.status(201).json({message:'Блюдо сохранено.',dish:result.rows[0]});
}));

app.put('/api/dishes/:id', auth, admin, asyncRoute(async (req,res) => {
  const {restaurant_id,name,description,price} = req.body;
  if (!restaurant_id || !name?.trim() || price === undefined || price === '' || Number(price) < 0)
    return res.status(400).json({error:'Проверьте заполнение полей.'});
  const result = await pool.query(
    'UPDATE dishes SET restaurant_id=$1,name=$2,description=$3,price=$4 WHERE id=$5 RETURNING *',
    [restaurant_id,name.trim(),description || '',Number(price),req.params.id]
  );
  if (!result.rowCount) return res.status(404).json({error:'Блюдо не найдено.'});
  res.json({message:'Изменения сохранены.',dish:result.rows[0]});
}));

app.delete('/api/dishes/:id', auth, admin, asyncRoute(async (req,res) => {
  const result = await pool.query('DELETE FROM dishes WHERE id=$1 RETURNING id',[req.params.id]);
  if (!result.rowCount) return res.status(404).json({error:'Блюдо не найдено.'});
  res.json({message:'Блюдо удалено.'});
}));

app.post('/api/orders', auth, asyncRoute(async (req,res) => {
  const {restaurant_id,items,address} = req.body;
  if (!restaurant_id || !Array.isArray(items) || !items.length || !address?.trim())
    return res.status(400).json({error:'Добавьте блюда и укажите адрес доставки.'});
  let total = 0;
  const safeItems = [];
  for (const item of items) {
    const found = await pool.query('SELECT id,name,price FROM dishes WHERE id=$1 AND restaurant_id=$2 AND available=true',[item.id,restaurant_id]);
    const qty = Number(item.quantity);
    if (!found.rowCount || !Number.isInteger(qty) || qty < 1 || qty > 50)
      return res.status(400).json({error:'В корзине есть некорректное блюдо или количество.'});
    const dish = found.rows[0];
    total += Number(dish.price) * qty;
    safeItems.push({id:dish.id,name:dish.name,price:Number(dish.price),quantity:qty});
  }
  const result = await pool.query(
    'INSERT INTO orders(user_id,restaurant_id,items,total,address) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [req.user.id,restaurant_id,JSON.stringify(safeItems),total,address.trim()]
  );
  res.status(201).json({message:'Заказ оформлен.',order:result.rows[0]});
}));

app.get('/api/orders', auth, asyncRoute(async (req,res) => {
  const result = await pool.query(`
    SELECT o.*, r.name AS restaurant_name
    FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
    WHERE o.user_id=$1 ORDER BY o.created_at DESC
  `,[req.user.id]);
  res.json(result.rows);
}));

app.use((req,res) => res.status(404).json({error:'Маршрут не найден.'}));
app.use((err,req,res,next) => {
  console.error(err);
  res.status(500).json({error:'Внутренняя ошибка сервера. Проверьте настройки и базу данных.'});
});

const port = process.env.PORT || 3000;
app.listen(port,() => console.log(`FoodGo запущен: http://localhost:${port}`));