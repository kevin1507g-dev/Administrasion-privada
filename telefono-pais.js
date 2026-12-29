/* Teléfonos de México (+52) y, solo en los números que registra Sistema Admin, de Estados Unidos o Canadá (+1).
   Aquí solo se arma y revisa el número antes de enviarlo; la validación que manda es la del servidor
   (access_private.interfon_numero_valido). Se rechazan las claves del Caribe y la 900, que también usan +1
   pero son llamadas internacionales caras o de tarifa especial. */
(function(){
 "use strict";
 const NO_PERMITIDAS=["242","246","264","268","284","345","441","473","649","658","664","721","758","767","784","809","829","849","868","869","876","900"];
 const PAISES=[{id:"mx",texto:"🇲🇽 México (+52)"},{id:"us",texto:"🇺🇸 Estados Unidos (+1)"}];
 // Devuelve el número en formato internacional (+52… o +1…) o null si no es válido.
 function telefonoE164(pais,valor){
  let d=String(valor||"").replace(/\D/g,"");
  if(pais==="us"){
   if(d.length===11&&d[0]==="1")d=d.slice(1);
   if(!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)||d.slice(1,3)==="11"||NO_PERMITIDAS.includes(d.slice(0,3)))return null;
   return "+1"+d;
  }
  if(d.length===13&&d.startsWith("521"))d=d.slice(3);
  else if(d.length===12&&d.startsWith("52"))d=d.slice(2);
  return /^\d{10}$/.test(d)?"+52"+d:null;
 }
 // Llena un <select> con México y Estados Unidos (México primero).
 function telefonoPaises(select){
  if(!select||select.options.length)return select;
  for(const p of PAISES)select.add(new Option(p.texto,p.id));
  select.value="mx";
  return select;
 }
 const ayuda=pais=>pais==="us"?"10 dígitos de Estados Unidos o Canadá":"10 dígitos";
 if(typeof window!=="undefined"){window.telefonoE164=telefonoE164;window.telefonoPaises=telefonoPaises;window.telefonoAyuda=ayuda;}
 if(typeof module!=="undefined")module.exports={telefonoE164,telefonoPaises,telefonoAyuda:ayuda,NO_PERMITIDAS};
})();
