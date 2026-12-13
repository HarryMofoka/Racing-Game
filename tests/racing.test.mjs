import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
	deleteSavedTrack,
	listSavedTracks,
	loadPlayerSettings,
	saveNamedTrack,
	savePlayerSettings,
	validateTrackCells,
} from '../js/Storage.js';

function createMemoryStorage() {
	const map = new Map();
	return {
		getItem: ( k ) => ( map.has( k ) ? map.get( k ) : null ),
		setItem: ( k, v ) => map.set( k, String( v ) ),
		removeItem: ( k ) => map.delete( k ),
	};
}

test( 'Storage.js saves, lists, updates, and deletes custom tracks cleanly', () => {
	const store = createMemoryStorage();
	assert.equal( listSavedTracks( store ).length, 0 );

	const saved = saveNamedTrack( 'Sunset Loop', 'encoded-abc', store );
	assert.ok( saved.id );
	assert.equal( listSavedTracks( store ).length, 1 );
	assert.equal( listSavedTracks( store )[ 0 ].name, 'Sunset Loop' );

	deleteSavedTrack( saved.id, store );
	assert.equal( listSavedTracks( store ).filter( ( t ) => t.id === saved.id ).length, 0 );
} );

test( 'validateTrackCells rejects empty/malformed tracks and accepts valid circuits', () => {
	assert.equal( validateTrackCells( [] ).valid, false );
	assert.equal( validateTrackCells( [ [ 0, 0, 'track-straight', 0 ] ] ).valid, false );
	const valid = validateTrackCells( [
		[ 0, 0, 'track-finish', 0 ],
		[ 0, 1, 'track-straight', 0 ],
		[ 1, 1, 'track-corner', 10 ],
		[ 1, 0, 'track-corner', 22 ],
	] );
	assert.equal( valid.valid, true );
} );

test( 'loadPlayerSettings and savePlayerSettings persist car, engine, difficulty, and audio', () => {
	const store = createMemoryStorage();
	const defaults = loadPlayerSettings( store );
	assert.equal( defaults.carIdx, 4 );
	assert.equal( defaults.engineType, 'i4' );

	savePlayerSettings( { carIdx: 6, engineType: 'EV', muted: true, masterVolume: 0.4 }, store );
	const reloaded = loadPlayerSettings( store );
	assert.equal( reloaded.carIdx, 6 );
	assert.equal( reloaded.engineType, 'EV' );
	assert.equal( reloaded.muted, true );
	assert.equal( reloaded.masterVolume, 0.4 );
} );

test( 'index.html removes unsafe-inline from script-src CSP and inline onclick handlers', () => {
	const html = fs.readFileSync( path.join( process.cwd(), 'index.html' ), 'utf8' );
	assert.match( html, /script-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/esm\.sh;/ );
	assert.equal( /onclick=/i.test( html ), false );
	assert.match( html, /id="loading-overlay"/ );
	assert.match( html, /id="btn-mute-toggle"/ );
} );

test( 'Audio.js EV pitch scaling, Controls.js touch detection, and AIController MAX_SPEED normalization', () => {
	const audioSrc = fs.readFileSync( path.join( process.cwd(), 'js', 'Audio.js' ), 'utf8' );
	assert.match( audioSrc, /remap\(\s*absSpeed,\s*0,\s*1,/ );
	assert.match( audioSrc, /setMuted\(/ );

	const ctrlSrc = fs.readFileSync( path.join( process.cwd(), 'js', 'Controls.js' ), 'utf8' );
	assert.match( ctrlSrc, /maxTouchPoints/ );

	const aiSrc = fs.readFileSync( path.join( process.cwd(), 'js', 'AIController.js' ), 'utf8' );
	assert.match( aiSrc, /MAX_SPEED/ );
	assert.equal( /\/\s*40\.0/.test( aiSrc ), false );
} );
