import Papa from 'papaparse';
import QRCode from 'qrcode';
import { format } from 'sql-formatter';
import { aggregate } from 'mingo';
window.StudioExtras = {
  Papa,
  QRCode,
  format,
  query: (rows, pipeline) => aggregate(rows, pipeline, { scriptEnabled: false }),
};
