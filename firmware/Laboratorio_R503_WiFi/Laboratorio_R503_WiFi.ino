// Laboratorio aislado R503 + WiFi. ESP32 Dev Module, Arduino ESP32 3.x.
// No controla relevadores, porton, cerradura ni la plataforma de produccion.
#include <WiFi.h>
#include <Preferences.h>
#include <Adafruit_Fingerprint.h>
#include <cJSON.h>

HardwareSerial sensorSerial(2);
Adafruit_Fingerprint lector(&sensorSerial);
Preferences prefs;
struct Red { char ssid[33]; char clave[65]; };
Red actual = {};
bool nvsOK=false, lectorOK=false, reconocer=false, creada=false, esperarRetiro=false;
String linea;
bool desbordada=false;

void led(uint8_t color){
  if(lectorOK) lector.LEDcontrol(FINGERPRINT_LED_ON,0,color);
}
void menu(){
  Serial.println("SISTEMA DE HUELLAS R503");
  Serial.println("1 - Registrar huella");
  Serial.println("2 - Reconocer huella");
  Serial.println("3 - Consultar memoria");
  Serial.println("4 - Eliminar huella de prueba");
  Serial.println("5 - Detener reconocimiento");
  Serial.println("0 - Mostrar menu");
  Serial.println("WIFI_LAB_V1");
}
void estadoWifi(){
  Serial.println(WiFi.status()==WL_CONNECTED ? "WIFI CONECTADO (enlace local)" : "WIFI DESCONECTADO");
}
bool conectar(const Red &r){
  WiFi.setAutoReconnect(false);
  WiFi.disconnect(false,false);
  delay(150);
  if(!r.ssid[0]) return false;
  WiFi.begin(r.ssid,r.clave);
  const unsigned long inicio=millis();
  while(millis()-inicio<18000UL){
    if(WiFi.status()==WL_CONNECTED && WiFi.localIP()!=IPAddress(0,0,0,0)){
      WiFi.setAutoReconnect(true);
      return true;
    }
    delay(100);
  }
  WiFi.disconnect(false,false);
  return false;
}
void cambiarRed(const char* s,const char* p){
  if(!nvsOK){ Serial.println("WIFI ERROR: memoria no disponible"); return; }
  if(!s||!p||strlen(s)==0||strlen(s)>32||strlen(p)<8||strlen(p)>63){
    Serial.println("WIFI ERROR: SSID 1-32 bytes y clave WPA 8-63 bytes"); return;
  }
  Red candidata={};
  memcpy(candidata.ssid,s,strlen(s)); memcpy(candidata.clave,p,strlen(p));
  reconocer=false;
  Serial.println("WIFI PROBANDO RED NUEVA");
  if(conectar(candidata) && prefs.putBytes("red",&candidata,sizeof(candidata))==sizeof(candidata)){
    actual=candidata;
    Serial.println("WIFI GUARDADO");
  }else{
    Serial.println("WIFI CAMBIO FALLIDO: recuperando red anterior");
    conectar(actual);
  }
  memset(&candidata,0,sizeof(candidata));
  estadoWifi();
}
void memoria(){
  if(!lectorOK){ Serial.println("LECTOR NO DETECTADO"); return; }
  if(lector.getParameters()==FINGERPRINT_OK){
    Serial.print("Capacidad del lector: "); Serial.println(lector.capacity);
  }
  if(lector.getTemplateCount()==FINGERPRINT_OK){
    Serial.print("Huellas almacenadas: "); Serial.println(lector.templateCount);
  }
}
void errorLectura(uint8_t r){
  led(FINGERPRINT_LED_RED);
  if(r==FINGERPRINT_FEATUREFAIL || r==FINGERPRINT_IMAGEMESS || r==FINGERPRINT_INVALIDIMAGE)
    Serial.println("LECTURA INCORRECTA: vuelve a colocar el dedo");
  else { Serial.print("ERROR. Codigo: "); Serial.println(r); }
}
bool capturar(uint8_t slot){
  unsigned long t=millis();
  while(millis()-t<20000UL){
    uint8_t r=lector.getImage();
    if(r==FINGERPRINT_OK){
      r=lector.image2Tz(slot);
      if(r==FINGERPRINT_OK)return true;
      errorLectura(r);return false;
    }
    if(r!=FINGERPRINT_NOFINGER){errorLectura(r);return false;}
    delay(80);
  }
  Serial.println("Tiempo agotado");return false;
}
bool retirar(){
  unsigned long t=millis();
  while(millis()-t<20000UL){
    if(lector.getImage()==FINGERPRINT_NOFINGER){delay(250);return true;}
    delay(80);
  }
  Serial.println("Retira el dedo e intenta de nuevo");return false;
}
void registrar(){
  reconocer=false;
  if(lector.getTemplateCount()!=FINGERPRINT_OK){Serial.println("Error de memoria");return;}
  if(lector.templateCount!=0){Serial.println("Memoria no vacia; no se sobrescribe");return;}
  led(FINGERPRINT_LED_BLUE);
  Serial.println("Coloca tu dedo de prueba");
  if(!capturar(1))return;
  Serial.println("Retira el dedo");
  if(!retirar())return;
  Serial.println("Coloca el mismo dedo");
  if(!capturar(2))return;
  uint8_t r=lector.createModel();
  if(r==FINGERPRINT_OK)r=lector.storeModel(1);
  if(r!=FINGERPRINT_OK){errorLectura(r);return;}
  creada=true;led(FINGERPRINT_LED_PURPLE);
  Serial.println("HUELLA DE PRUEBA REGISTRADA ID 1");
}
void buscar(){
  uint8_t r=lector.getImage();
  if(r==FINGERPRINT_NOFINGER){
    if(esperarRetiro){esperarRetiro=false;led(FINGERPRINT_LED_BLUE);}
    return;
  }
  if(esperarRetiro)return;
  esperarRetiro=true;
  if(r!=FINGERPRINT_OK){errorLectura(r);return;}
  r=lector.image2Tz();
  if(r!=FINGERPRINT_OK){errorLectura(r);return;}
  // Prueba de ID 1 exclusivamente; no genera autorizacion fisica.
  r=lector.fingerFastSearch();
  if(r==FINGERPRINT_OK && lector.fingerID==1){
    led(FINGERPRINT_LED_PURPLE);Serial.println("HUELLA RECONOCIDA ID 1 (solo prueba)");
  }else if(r==FINGERPRINT_NOTFOUND || r==FINGERPRINT_OK){
    led(FINGERPRINT_LED_RED);Serial.println("HUELLA NO RECONOCIDA PARA LA PRUEBA");
  }else errorLectura(r);
}
void comando(String &s){
  if(s=="0"){menu();return;}
  if(s=="WIFI_STATUS"){estadoWifi();return;}
  if(s.startsWith("{")){
    cJSON* j=cJSON_Parse(s.c_str());
    if(j){
      cJSON* op=cJSON_GetObjectItemCaseSensitive(j,"op");
      cJSON* ss=cJSON_GetObjectItemCaseSensitive(j,"ssid");
      cJSON* pw=cJSON_GetObjectItemCaseSensitive(j,"clave");
      if(cJSON_IsString(op)&&strcmp(op->valuestring,"wifi")==0&&cJSON_IsString(ss)&&cJSON_IsString(pw))
        cambiarRed(ss->valuestring,pw->valuestring);
      else Serial.println("WIFI ERROR: comando invalido");
      if(cJSON_IsString(pw))memset(pw->valuestring,0,strlen(pw->valuestring));
      cJSON_Delete(j);
    }else Serial.println("WIFI ERROR: formato invalido");
    return;
  }
  if(!lectorOK){Serial.println("LECTOR NO DETECTADO");return;}
  if(s=="1")registrar();
  else if(s=="2"){reconocer=true;esperarRetiro=false;led(FINGERPRINT_LED_BLUE);Serial.println("RECONOCIMIENTO ACTIVADO");}
  else if(s=="3")memoria();
  else if(s=="4"){
    reconocer=false;
    if(!creada){Serial.println("No hay huella de esta sesion");return;}
    uint8_t r=lector.deleteModel(1);
    if(r==FINGERPRINT_OK){creada=false;Serial.println("HUELLA DE PRUEBA ELIMINADA");}
    else errorLectura(r);
  }else if(s=="5"){reconocer=false;led(FINGERPRINT_LED_BLUE);Serial.println("RECONOCIMIENTO DETENIDO");}
}
void setup(){
  Serial.begin(115200);
  sensorSerial.begin(57600,SERIAL_8N1,16,17);
  delay(600);
  lectorOK=lector.verifyPassword();
  Serial.println(lectorOK?"LECTOR CONECTADO":"LECTOR NO DETECTADO");
  led(FINGERPRINT_LED_BLUE);
  nvsOK=prefs.begin("wifi_lab",false);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  if(nvsOK && prefs.getBytesLength("red")==sizeof(actual)){
    if(prefs.getBytes("red",&actual,sizeof(actual))==sizeof(actual)){
      actual.ssid[32]=0;actual.clave[64]=0;conectar(actual);
    }
  }
  estadoWifi();menu();
}
void loop(){
  while(Serial.available()){
    char c=Serial.read();
    if(c=='\n'){
      if(!desbordada && linea.length())comando(linea);
      for(size_t i=0;i<linea.length();i++)linea.setCharAt(i,0);
      linea="";desbordada=false;
    }else if(c!='\r'){
      if(linea.length()<768&&!desbordada)linea+=c;
      else desbordada=true;
    }
  }
  if(reconocer && lectorOK)buscar();
  delay(80);
}
