import path from 'node:path';

const CORE_SPECS: Record<string, any> = {
  'ep_etherpad-lite/node/db/DB': require('./db/DB'),
  'ep_etherpad-lite/node/utils/Minify': require('./utils/Minify'),
  'ep_etherpad-lite/node/hooks/express': require('./hooks/express'),
  'ep_etherpad-lite/node/hooks/express/static': require('./hooks/express/static'),
  'ep_etherpad-lite/node/stats': require('./stats'),
  'ep_etherpad-lite/node/hooks/i18n': require('./hooks/i18n'),
  'ep_etherpad-lite/node/hooks/express/specialpages': require('./hooks/express/specialpages'),
  'ep_etherpad-lite/node/hooks/express/padurlsanitize': require('./hooks/express/padurlsanitize'),
  'ep_etherpad-lite/node/hooks/express/tokenTransfer': require('./hooks/express/tokenTransfer'),
  'ep_etherpad-lite/node/hooks/express/pwa': require('./hooks/express/pwa'),
  'ep_etherpad-lite/node/hooks/express/apicalls': require('./hooks/express/apicalls'),
  'ep_etherpad-lite/node/hooks/express/importexport': require('./hooks/express/importexport'),
  'ep_etherpad-lite/node/hooks/express/acdeApi': require('./hooks/express/acdeApi'),
  'ep_etherpad-lite/node/hooks/express/errorhandling': require('./hooks/express/errorhandling'),
  'ep_etherpad-lite/node/hooks/express/socketio': require('./hooks/express/socketio'),
  'ep_etherpad-lite/node/handler/PadMessageHandler': require('./handler/PadMessageHandler'),
  'ep_etherpad-lite/node/utils/PadRetention': require('./utils/PadRetention'),
  'ep_etherpad-lite/static/js/pluginfw/shared': require('../static/js/pluginfw/shared'),
  'ep_etherpad-lite/node/utils/SkinColors': require('./utils/SkinColors'),
};

export function getCoreModuleMap(rootDir: string): Map<string, any> {
  const map = new Map<string, any>();
  for (const [spec, mod] of Object.entries(CORE_SPECS)) {
    map.set(spec, mod);
    const sub = spec.slice('ep_etherpad-lite/'.length);
    map.set(path.join(rootDir, 'src', sub), mod);
    map.set(path.join(rootDir, 'ep_etherpad-lite', sub), mod);
    map.set(path.join(rootDir, 'node_modules/ep_etherpad-lite', sub), mod);
  }
  return map;
}

export function coreRequire(id: string): any {
  if (Object.prototype.hasOwnProperty.call(CORE_SPECS, id)) {
    return CORE_SPECS[id];
  }
  return require(id);
}
