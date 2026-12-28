module.exports = {
  dependency: {
    platforms: {
      kepler: {
        autolink: {
          VelaGuide: {
            uiComponentName: '/org.vela.vega.guide',
            linkDynamic: true,
            provider: 'application',
            components: ['VelaGuide'],
            turbomodules: [],
          },
        },
      },
    },
  },
};
