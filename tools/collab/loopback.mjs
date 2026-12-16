// Ephemeral loopback-only MQTT subset for browser tests. No persistence or logging.
import { WebSocketServer } from 'ws';
import mqtt from 'mqtt-packet';
const server = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 8000100 });
server.on('listening', () => console.log(server.address().port));
server.on('connection', (client) => {
  const sub = new Set();
  const send = (p) => {
    if (client.readyState === 1) client.send(mqtt.generate(p));
  };
  client.deliver = ({ topic, payload }) => {
    if ([...sub].some((x) => x === topic || (x.endsWith('/+') && topic.startsWith(x.slice(0, -1)))))
      send({ cmd: 'publish', topic, payload, qos: 0 });
  };
  const parser = mqtt.parser();
  parser.on('error', () => client.close());
  client.on('error', () => {});
  parser.on('packet', (p) => {
    if (p.cmd === 'connect') send({ cmd: 'connack', returnCode: 0 });
    if (p.cmd === 'subscribe') {
      for (const s of p.subscriptions) sub.add(s.topic);
      send({ cmd: 'suback', messageId: p.messageId, granted: p.subscriptions.map(() => 0) });
    }
    if (p.cmd === 'publish') for (const peer of server.clients) peer.deliver(p);
    if (p.cmd === 'pingreq') send({ cmd: 'pingresp' });
    if (p.cmd === 'disconnect') client.close();
  });
  client.on('message', (buf) => parser.parse(buf));
});
process.stdin.resume();
process.stdin.on('end', () => process.exit(0));
