// Ephemeral loopback-only MQTT subset for browser tests. No persistence or logging.
import { WebSocketServer } from 'ws';
import mqtt from 'mqtt-packet';
const server = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 8000100 });
server.on('listening', () => console.log(server.address().port));
const faults = process.env.NKDB_TEST_NETWORK === 'jitter'
let subscriptions=0, droppedPart=false
const counts = { delivered:0, delayed:0, duplicated:0, dropped:0, reordered:0 }
server.on('connection', (client) => {
  let last=0, dropDiscovery=false
  const sub = new Set();
  const send = (p) => {
    if (client.readyState === 1) client.send(mqtt.generate(p));
  };
  client.deliver = ({ topic, payload }) => {
    if (![...sub].some(x => x === topic || (x.endsWith('/+') && topic.startsWith(x.slice(0,-1)))))return
    const packet = {cmd:'publish',topic,payload,qos:0}
    // One encrypted 12 KB fragment, delivered to a single guest. The
    // broker never sees transport control kinds or the invitation key.
    if(!droppedPart && process.env.NKDB_TEST_NETWORK==='lost-part' && payload.length===12042){
      droppedPart=true
      return
    }
    if(process.env.NKDB_TEST_NETWORK==='slow-seed' && payload.length===12042){
      setTimeout(()=>send(packet),1400)
      return
    }
    if(!faults)return send(packet)
    const n=++counts.delivered
    if(n%113===0){ counts.dropped++; return }
    const deliver=()=>{
      if(client.readyState!==1)return
      if(n<last)counts.reordered++
      last=Math.max(last,n)
      send(packet)
    }
    const delay=n%5===0?90:8+(n%11)
    counts.delayed++
    setTimeout(deliver,delay)
    if(n%29===0){
      counts.duplicated++
      setTimeout(deliver,delay+30)
    }
  };
  const parser = mqtt.parser();
  parser.on('error', () => client.close());
  client.on('error', () => {});
  parser.on('packet', (p) => {
    if (p.cmd === 'connect') send({ cmd: 'connack', returnCode: 0 });
    if (p.cmd === 'subscribe') {
      // Fault only the first guest, so a reconnect can recover.
      if (++subscriptions===2 && process.env.NKDB_TEST_NETWORK==='partial-suback') {
        const granted=p.subscriptions.map(({topic})=>{
          if(!topic.endsWith('/room/+'))return 128
          sub.add(topic)
          return 0
        })
        send({cmd:'suback',messageId:p.messageId,granted})
        return
      }
      dropDiscovery=subscriptions===2 && process.env.NKDB_TEST_NETWORK==='lost-hello'
      for (const s of p.subscriptions) sub.add(s.topic);
      send({ cmd: 'suback', messageId: p.messageId, granted: p.subscriptions.map(() => 0) });
    }
    if (p.cmd === 'publish' && dropDiscovery && p.topic.includes('/room/')) {
      dropDiscovery=false
      return
    }
    if (p.cmd === 'publish') for (const peer of server.clients) peer.deliver(p);
    if (p.cmd === 'pingreq') send({ cmd: 'pingresp' });
    if (p.cmd === 'disconnect') client.close();
  });
  client.on('message', (buf) => parser.parse(buf));
});
process.stdin.resume();
process.stdin.on('end', () => {
  if(faults)console.log(JSON.stringify(counts))
  process.exit(0)
});
