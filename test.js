/**
 * Self-contained smoke test: starts an ephemeral static HTTP server, verifies
 * index.html, editor.html, JS modules, and core GLB/audio assets load with HTTP 200,
 * and exits non-zero on any failure.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const mime = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'application/javascript; charset=utf-8',
	'.glb': 'model/gltf-binary',
	'.ogg': 'audio/ogg',
	'.png': 'image/png',
};

const server = http.createServer( ( req, res ) => {
	const clean = ( req.url || '/' ).split( '?' )[ 0 ];
	const rel = clean === '/' ? 'index.html' : clean.replace( /^\/+/, '' );
	const full = path.resolve( root, rel );
	if ( ! full.startsWith( root ) || ! fs.existsSync( full ) || ! fs.statSync( full ).isFile() ) {
		res.writeHead( 404 );
		res.end( 'Not Found' );
		return;
	}
	res.writeHead( 200, { 'Content-Type': mime[ path.extname( full ) ] || 'application/octet-stream' } );
	fs.createReadStream( full ).pipe( res );
} );

await new Promise( ( resolve ) => server.listen( 0, '127.0.0.1', resolve ) );
const { port } = server.address();
const base = `http://127.0.0.1:${ port }`;

const urls = [
	'/index.html',
	'/editor.html',
	'/js/main.js',
	'/js/Storage.js',
	'/js/Track.js',
	'/js/AIController.js',
	'/js/Vehicle.js',
	'/js/Audio.js',
	'/models/raceCarGreen.glb',
	'/models/track-finish.glb',
	'/audio/engine.ogg',
];

try {
	for ( const u of urls ) {
		const res = await fetch( base + u );
		assert.equal( res.status, 200, `Expected HTTP 200 for ${ u }, got ${ res.status }` );
	}
	console.log( `E2E smoke check passed (${ urls.length }/${ urls.length } assets served HTTP 200).` );
} finally {
	server.close();
}
