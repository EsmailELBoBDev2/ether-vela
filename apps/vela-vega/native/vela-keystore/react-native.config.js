module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          VelaKeystore: {
            libraryName: 'libVelaKeystore.so',
            linkDynamic: false,
            provider: 'application',
            components: [],
            turbomodules: ['VelaKeystore'],
          },
        },
      },
    },
  },
};
