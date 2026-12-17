"use strict";
(function(){
  // Minimal MQTT 3.1.1 client over WebSocket: CONNECT, SUBSCRIBE, QoS 0
  // PUBLISH, PINGREQ. Enough for the Remote/Local message bus.
  const PING_MS=20000;

  function utf8(value){ return new TextEncoder().encode(value); }
  function concat(parts){
    let total=0;
    for(const part of parts) total+=part.length;
    const out=new Uint8Array(total);
    let offset=0;
    for(const part of parts){ out.set(part,offset); offset+=part.length; }
    return out;
  }
  function encodeString(value){
    const bytes=utf8(value);
    const out=new Uint8Array(2+bytes.length);
    out[0]=bytes.length>>8;
    out[1]=bytes.length&255;
    out.set(bytes,2);
    return out;
  }
  function encodeLength(length){
    const out=[];
    do{
      let digit=length%128;
      length=Math.floor(length/128);
      if(length>0) digit|=128;
      out.push(digit);
    }while(length>0);
    return Uint8Array.from(out);
  }
  function packet(type,flags,body){
    return concat([Uint8Array.of((type<<4)|flags),encodeLength(body.length),body]);
  }

  window.MargododoMqtt=class {
    constructor(options){
      this.options=options;
      this.socket=null;
      this.ready=false;
      this.buffer=new Uint8Array(0);
      this.pingTimer=null;
      this.lastPacketAt=0;
    }

    connect(){
      this.close();
      let socket;
      try{ socket=new WebSocket(this.options.url,['mqtt']); }
      catch(error){
        this.options.onClose('WebSocket indisponible ('+(error && error.message || error)+').');
        return;
      }
      socket.binaryType='arraybuffer';
      this.socket=socket;
      this.lastPacketAt=Date.now();
      const active=()=>socket===this.socket;
      const keepalive=Math.max(10,Math.round(this.options.keepaliveSeconds || 45));
      socket.onopen=()=>{
        if(!active()) return;
        const clientId=encodeString(this.options.clientId || 'margododo');
        const variables=Uint8Array.of(4,2,keepalive>>8,keepalive&255);
        socket.send(packet(1,0,concat([encodeString('MQTT'),variables,clientId])));
      };
      socket.onmessage=(event)=>{
        if(!active()) return;
        this.lastPacketAt=Date.now();
        this.buffer=concat([this.buffer,new Uint8Array(event.data)]);
        this.read();
      };
      socket.onclose=()=>{
        if(!active()) return;
        this.detach();
        this.options.onClose('Connexion fermée.');
      };
      socket.onerror=()=>{};
    }

    detach(){
      const socket=this.socket;
      this.socket=null;
      this.ready=false;
      this.buffer=new Uint8Array(0);
      this.stopPing();
      if(!socket) return;
      socket.onopen=null;
      socket.onmessage=null;
      socket.onclose=null;
      socket.onerror=null;
      try{ socket.close(); }catch(e){}
    }

    close(){
      const socket=this.socket;
      if(socket && this.ready){
        try{ socket.send(packet(14,0,new Uint8Array(0))); }catch(e){}
      }
      this.detach();
    }

    read(){
      for(;;){
        const buffer=this.buffer;
        if(buffer.length<2) return;
        let length=0, multiplier=1, offset=1, byte;
        do{
          if(offset>=buffer.length) return;
          byte=buffer[offset++];
          length+=(byte&127)*multiplier;
          multiplier*=128;
          if(multiplier>128*128*128){ this.detach(); this.options.onClose('Trame MQTT invalide.'); return; }
        }while(byte&128);
        if(buffer.length<offset+length) return;
        const type=buffer[0]>>4;
        const body=buffer.subarray(offset,offset+length);
        this.buffer=buffer.subarray(offset+length);
        if(type===2){
          if(body.length<2 || body[1]!==0){
            this.detach();
            this.options.onClose('Connexion refusée par le courtier MQTT.');
            return;
          }
          this.ready=true;
          this.startPing();
          const topics=this.options.topics || (this.options.topic ? [this.options.topic] : []);
          if(topics.length){
            const parts=[Uint8Array.of(0,1)];
            for(const topic of topics) parts.push(encodeString(topic),Uint8Array.of(0));
            this.socket.send(packet(8,2,concat(parts)));
          }
          this.options.onOpen();
        }else if(type===3){
          if(body.length<2) continue;
          const topicLength=(body[0]<<8)|body[1];
          if(body.length<2+topicLength) continue;
          const decoder=new TextDecoder();
          const topic=decoder.decode(body.subarray(2,2+topicLength));
          const payload=decoder.decode(body.subarray(2+topicLength));
          this.options.onMessage(topic,payload);
        }
      }
    }

    startPing(){
      this.stopPing();
      const socket=this.socket;
      this.pingTimer=setInterval(()=>{
        if(socket!==this.socket || !this.ready) return;
        try{ socket.send(packet(12,0,new Uint8Array(0))); }catch(e){}
      },PING_MS);
    }

    stopPing(){
      clearInterval(this.pingTimer);
      this.pingTimer=null;
    }

    publish(topic,payload){
      const socket=this.socket;
      if(!socket || !this.ready) return false;
      try{
        socket.send(packet(3,0,concat([encodeString(topic),utf8(payload)])));
      }catch(e){
        return false;
      }
      return true;
    }
  };
})();
