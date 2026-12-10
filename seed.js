require('dotenv').config();
const { Pool } = require('pg');
const bcrypt = require('bcrypt');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      INSERT INTO restaurants (name,cuisine,address,delivery_minutes) VALUES
      ('Basilico','Итальянская','Алматы, ул. Абая, 10',35),
      ('Sakura House','Японская','Алматы, ул. Назарбаева, 25',40),
      ('Burger Lab','Бургеры','Алматы, пр. Достык, 18',30),
      ('Green Bowl','Здоровое питание','Алматы, ул. Сатпаева, 42',25),
      ('The Sweet Spot','Десерты','Алматы, ул. Панфилова, 7',30)
      ON CONFLICT DO NOTHING;
    `);

    const users = [
      ['Алина','alina@example.com'], ['Данияр','daniyar@example.com'],
      ['Мадина','madina@example.com'], ['Арман','arman@example.com'],
      ['София','sofia@example.com']
    ];
    for (const [name,email] of users) {
      const hash = await bcrypt.hash('foodgo123', 10);
      await client.query(
        'INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO NOTHING',
        [name,email,hash]
      );
    }

    const dishes = [
      [1,'Маргарита','Пицца с томатами, моцареллой и базиликом',3200],
      [1,'Паста Карбонара','Паста в сливочном соусе',3800],
      [2,'Филадельфия','Роллы с лососем и сливочным сыром',4500],
      [2,'Калифорния','Роллы с крабом и авокадо',3900],
      [3,'Классический бургер','Говяжья котлета, салат и фирменный соус',2900],
      [3,'Картофель фри','Хрустящий картофель',900],
      [4,'Боул с курицей','Курица, рис, овощи и соус',2800],
      [4,'Овощной салат','Свежие сезонные овощи',1900],
      [5,'Чизкейк','Нежный ванильный чизкейк',1600],
      [5,'Шоколадный брауни','Шоколадный десерт',1400]
    ];
    for (const d of dishes) {
      await client.query(
        'INSERT INTO dishes(restaurant_id,name,description,price) SELECT $1::int,$2::varchar,$3,$4 WHERE NOT EXISTS (SELECT 1 FROM dishes WHERE restaurant_id=$1::int AND name=$2::varchar)',
        d
      );
    }

    const userRows = await client.query('SELECT id FROM users ORDER BY id LIMIT 5');
    const orderRows = [
      [0,1,[{name:'Маргарита',quantity:1,price:3200}],3200,'Алматы, ул. Абая, 15','Доставлен'],
      [1,2,[{name:'Филадельфия',quantity:2,price:4500}],9000,'Алматы, ул. Сатпаева, 20','В пути'],
      [2,3,[{name:'Классический бургер',quantity:1,price:2900}],2900,'Алматы, ул. Байтурсынова, 8','Готовится'],
      [3,4,[{name:'Боул с курицей',quantity:1,price:2800}],2800,'Алматы, ул. Жандосова, 5','Принят'],
      [4,5,[{name:'Чизкейк',quantity:2,price:1600}],3200,'Алматы, ул. Кабанбай батыра, 12','Доставлен']
    ];
    for (const o of orderRows) {
      if (userRows.rows[o[0]]) {
        await client.query(
          'INSERT INTO orders(user_id,restaurant_id,items,total,address,status) SELECT $1,$2,$3,$4,$5,$6 WHERE NOT EXISTS (SELECT 1 FROM orders WHERE user_id=$1 AND restaurant_id=$2)',
          [userRows.rows[o[0]].id,o[1],JSON.stringify(o[2]),o[3],o[4],o[5]]
        );
      }
    }
    await client.query('COMMIT');
    console.log('Тестовые данные добавлены. Демо-пароль пользователей: foodgo123');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}
seed().catch(e => { console.error(e); process.exit(1); });