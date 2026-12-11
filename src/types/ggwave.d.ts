// ggwave ships no type declarations; the surface we use is wrapped in utils/ggwaveCodec.ts
declare module 'ggwave' {
  const factory: () => Promise<any>;
  export default factory;
}
