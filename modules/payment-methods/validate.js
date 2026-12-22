const fail=(message,statusCode=400)=>{throw Object.assign(Error(message),{statusCode});};
const HIDE_AFTER_DAYS=30;
function text(value,label,max=200,required=false){
  if(value!==undefined&&value!==null&&typeof value!=='string')fail(`${label}: formato inválido`);
  const result=String(value||'').trim();
  if(result.length>max||required&&!result)fail(`${label}: ${required?'completá el campo; ':''}máximo ${max} caracteres`);
  return result;
}
function day(value,label){
  if(!value)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value).toISOString().slice(0,10)!==value)fail(`${label}: fecha inválida`);
  return value;
}
function validate(kind,body){
  if(!body||typeof body!=='object'||Array.isArray(body))fail('Datos inválidos');
  if(kind==='payment_faq')return {question:text(body.question,'Pregunta',300,true),answer:text(body.answer,'Respuesta',4000,true)};
  if(kind==='payment_notice')return {itemName:text(body.itemName,'Cuenta',200,true),message:text(body.message,'Mensaje',600)};
  if(kind!=='payment_item')fail('Sección no encontrada',404);
  if(!['own','fin','link','club'].includes(body.section))fail('Tipo inválido');
  if(!Array.isArray(body.rows)||body.rows.length>20)fail('Datos: máximo 20 filas');
  const rows=body.rows.map(r=>{if(!r||typeof r!=='object')fail('Fila inválida');return {label:text(r.label,'Dato',60,true),value:text(r.value,'Valor',500,true)};});
  if(!Array.isArray(body.tags)||body.tags.length>6)fail('Etiquetas: máximo 6');
  const pct=body.pct===''||body.pct==null?null:Number(body.pct);
  if(pct!==null&&(!Number.isFinite(pct)||pct<0||pct>100))fail('Porcentaje: ingresá un número de 0 a 100');
  const status=body.status==='baja'?'baja':'active';
  const bajaDate=status==='baja'?day(body.bajaDate,'Fecha de baja'):null;
  if(status==='baja'&&!bajaDate)fail('Fecha de baja: completá el campo');
  const color=text(body.color,'Color',7)||'#3589ff';
  if(!/^#[0-9a-fA-F]{6}$/.test(color))fail('Color inválido');
  return {section:body.section,name:text(body.name,'Nombre',160,true),sub:text(body.sub,'Subtítulo',200),logo:text(body.logo,'Logo',3)||'$',color,priority:body.priority===true,tags:body.tags.map(t=>text(t,'Etiqueta',40,true)),who:text(body.who,'Quiénes la usan',200),rows,note:text(body.note,'Nota',1500),warn:text(body.warn,'Advertencia',1500),pct,status,bajaDate};
}
// Una cuenta dada de baja se oculta a los closers a los 30 días; administración la sigue viendo.
function hideOn(bajaDate){if(!bajaDate)return null;const d=new Date(`${bajaDate}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+HIDE_AFTER_DAYS);return d.toISOString().slice(0,10);}
function isHidden(data,today){return data.status==='baja'&&Boolean(data.bajaDate)&&hideOn(data.bajaDate)<=today;}
module.exports={validate,hideOn,isHidden,HIDE_AFTER_DAYS};
