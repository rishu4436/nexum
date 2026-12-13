import {createServer} from "node:http";
import {readFileSync} from "node:fs";
const page=readFileSync(new URL("../../examples/widget-host/index.html",import.meta.url));
createServer((_request,response)=>{
  response.writeHead(200,{"Content-Type":"text/html"});
  response.end(page);
}).listen(4174,"localhost");
