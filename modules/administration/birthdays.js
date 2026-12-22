const express = require('express');
const {createStore} = require('./service');
function todayBirthdays(rows, now = new Date(), userEmail = '') {
  const date = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Argentina/Buenos_Aires'}).format(now);
  const year = Number(date.slice(0, 4)), leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const matches = day => day === date.slice(5) || (!leap && date.slice(5) === '02-28' && day === '02-29');
  return {date, people: rows.filter(row => !row.archived && /^\d{4}-\d{2}-\d{2}$/.test(row.data?.birthday || '') && matches(row.data.birthday.slice(5)))
    .map(row => ({name: row.data.name, isSelf: Boolean(userEmail && String(row.data.email || '').trim().toLowerCase() === String(userEmail).trim().toLowerCase())})).filter(row => row.name).sort((a,b) => a.name.localeCompare(b.name,'es'))};
}
function createRouter(store = createStore()) {
  const router = express.Router();
  router.get('/', async (req,res,next) => {
    res.set('Cache-Control','no-store');
    if (!req.authUser) return res.status(401).json({message:'Sesión requerida'});
    try {res.json(todayBirthdays(await store.list('team'), new Date(), req.authUser.email));} catch (error) {next(error);}
  });
  return router;
}
module.exports = {todayBirthdays, createRouter};
