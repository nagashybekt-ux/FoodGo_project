const API = '/api';
const token = () => localStorage.getItem('foodgo_token');
const money = n => new Intl.NumberFormat('ru-RU').format(Number(n)) + ' ₸';
async function request(url, options={}) {
  const headers = {'Content-Type':'application/json',...(options.headers||{})};
  if (token()) headers.Authorization = 'Bearer ' + token();
  const response = await fetch(API+url,{...options,headers});
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || 'Произошла ошибка');
  return data;
}
function showMessage(el,text,isError=false){el.textContent=text;el.className='message'+(isError?' error':'');}
function logout(){localStorage.removeItem('foodgo_token');localStorage.removeItem('foodgo_user');location.href='login.html';}
