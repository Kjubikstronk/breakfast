import { minify_sync } from "terser";
export const isStrict = () => false;
export const load = async () => (code) => minify_sync(code).code;
