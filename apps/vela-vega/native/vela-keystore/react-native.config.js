module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          VelaKeystore: {
            libraryName: 'libVelaKeystore.so',
            linkDynamic: true,
            provider: 'application',
            components: [],
            turbomodules: ['VelaKeystore'],
          },
        },
      },
    },
  },
};
