/** pdfjs-dist ships typings for the package root and `legacy/build/pdf.mjs`, but not for the modern `build/pdf.mjs` path. */
declare module 'pdfjs-dist/build/pdf.mjs' {
  export * from 'pdfjs-dist';
}
