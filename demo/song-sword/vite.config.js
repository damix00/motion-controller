import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { WebSocketServer } from 'ws';
import { resolve } from 'node:path';
import { networkInterfaces } from 'node:os';

// Phones only expose motion sensors on secure (HTTPS) pages, so the dev server
// runs with a self-signed certificate. The phone (controller.html) and the PC
// (index.html) talk through a tiny WebSocket relay mounted on the same server
// at /relay: every message from one client is forwarded to all the others.
function relayPlugin() {
  return {
    name: 'sensor-relay',
    configureServer(server) {
      // LAN addresses, so the game can tell you what to open on the phone.
      server.middlewares.use('/lan', (req, res) => {
        const ips = Object.values(networkInterfaces()).flat()
          .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(ips));
      });

      const wss = new WebSocketServer({ noServer: true });

      server.httpServer?.on('upgrade', (req, socket, head) => {
        if (req.url !== '/relay') return; // leave Vite's HMR socket alone
        wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
      });

      wss.on('connection', (ws) => {
        ws.on('message', (data, isBinary) => {
          for (const client of wss.clients) {
            if (client !== ws && client.readyState === 1) client.send(data, { binary: isBinary });
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [basicSsl(), relayPlugin()],
  server: { host: true, port: 5173 },
  build: {
    rollupOptions: {
      input: {
        game: resolve(import.meta.dirname, 'index.html'),
        controller: resolve(import.meta.dirname, 'controller.html'),
      },
    },
  },
});
