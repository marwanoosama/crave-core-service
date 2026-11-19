import {config} from "dotenv";
import path from "path";

const testEnvDir = path.resolve(__dirname, "../..");

config({path: path.join(testEnvDir, ".env.test")});
config({path: path.join(testEnvDir, ".env.test.local"), override: true});
