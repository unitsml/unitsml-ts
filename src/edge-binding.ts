// Binds the parser every unitsml entry point uses to asciiunits/edge.
import * as edgeAsciiUnits from "asciiunits/edge";
import { useAsciiUnits } from "./ascii.js";

useAsciiUnits(edgeAsciiUnits);
