import config from '@iobroker/ox-config/oxfmt.config.mjs';

// Die Wurzelkonfiguration gilt auch für src-admin, deshalb steht dessen Ausgabeverzeichnis hier.
export default {
    ...config,
    ignorePatterns: [...(config.ignorePatterns ?? []), '/admin/', '/widgets/', '/test/', '/src-admin/build/'],
};
