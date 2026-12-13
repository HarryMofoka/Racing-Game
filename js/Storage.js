/**
 * Unified persistence for Racing-Game custom tracks and player preferences.
 */

const TRACKS_KEY = 'racing_custom_tracks_v1';
const LEGACY_EDITOR_KEY = 'racing-editor-cells';
const SETTINGS_KEY = 'racing_player_settings_v1';

export const DEFAULT_SETTINGS = {
	carIdx: 4,
	engineType: 'i4',
	aiDifficulty: 'hard',
	muted: false,
	masterVolume: 0.85,
};

function getStorage( storageOverride ) {
	if ( storageOverride ) return storageOverride;
	try {
		return typeof localStorage !== 'undefined' ? localStorage : null;
	} catch {
		return null;
	}
}

export function validateTrackCells( cells ) {
	if ( ! Array.isArray( cells ) || cells.length < 4 ) {
		return { valid: false, reason: 'Track must contain at least 4 road cells.' };
	}

	let roadCount = 0;
	let hasFinish = false;

	for ( const cell of cells ) {
		if ( ! Array.isArray( cell ) || cell.length < 4 ) {
			return { valid: false, reason: 'Track contains a malformed cell entry.' };
		}
		const [ gx, gz, type, orient ] = cell;
		if ( ! Number.isFinite( gx ) || ! Number.isFinite( gz ) || typeof type !== 'string' || ! Number.isFinite( orient ) ) {
			return { valid: false, reason: 'Track cell coordinates or orientation are invalid.' };
		}
		if ( type.startsWith( 'track-' ) ) roadCount ++;
		if ( type === 'track-finish' ) hasFinish = true;
	}

	if ( roadCount < 4 ) {
		return { valid: false, reason: 'Track must contain at least 4 connected road tiles.' };
	}
	if ( ! hasFinish ) {
		return { valid: false, reason: 'Track is missing a start/finish tile.' };
	}

	return { valid: true };
}

export function listSavedTracks( storageOverride ) {
	const store = getStorage( storageOverride );
	if ( ! store ) return [];

	let tracks = [];
	try {
		const raw = store.getItem( TRACKS_KEY );
		if ( raw ) {
			const parsed = JSON.parse( raw );
			if ( Array.isArray( parsed ) ) tracks = parsed;
		}
	} catch {
		tracks = [];
	}

	// Surface latest editor autosave if not already listed
	const legacyEncoded = store.getItem( LEGACY_EDITOR_KEY );
	if ( legacyEncoded && ! tracks.some( ( t ) => t.encoded === legacyEncoded ) ) {
		tracks.unshift( {
			id: 'editor-autosave',
			name: 'Editor Autosave',
			encoded: legacyEncoded,
			updatedAt: new Date().toISOString(),
		} );
	}

	return tracks;
}

export function saveNamedTrack( name, encoded, storageOverride ) {
	const store = getStorage( storageOverride );
	if ( ! store || ! encoded ) return null;

	const cleanName = String( name || 'Custom Track' ).trim().slice( 0, 48 ) || 'Custom Track';
	const existing = listSavedTracks( store ).filter( ( t ) => t.id !== 'editor-autosave' );
	const idx = existing.findIndex( ( t ) => t.name.toLowerCase() === cleanName.toLowerCase() );

	const entry = {
		id: idx >= 0 ? existing[ idx ].id : `trk-${Date.now().toString( 36 )}`,
		name: cleanName,
		encoded,
		updatedAt: new Date().toISOString(),
	};

	if ( idx >= 0 ) existing[ idx ] = entry;
	else existing.unshift( entry );

	store.setItem( TRACKS_KEY, JSON.stringify( existing.slice( 0, 20 ) ) );
	store.setItem( LEGACY_EDITOR_KEY, encoded );
	return entry;
}

export function deleteSavedTrack( id, storageOverride ) {
	const store = getStorage( storageOverride );
	if ( ! store ) return;

	if ( id === 'editor-autosave' ) {
		store.removeItem( LEGACY_EDITOR_KEY );
		return;
	}

	const existing = listSavedTracks( store ).filter( ( t ) => t.id !== 'editor-autosave' && t.id !== id );
	store.setItem( TRACKS_KEY, JSON.stringify( existing ) );
}

export function loadPlayerSettings( storageOverride ) {
	const store = getStorage( storageOverride );
	if ( ! store ) return { ...DEFAULT_SETTINGS };

	try {
		const raw = store.getItem( SETTINGS_KEY );
		if ( ! raw ) return { ...DEFAULT_SETTINGS };
		const parsed = JSON.parse( raw );
		return {
			...DEFAULT_SETTINGS,
			...parsed,
		};
	} catch {
		return { ...DEFAULT_SETTINGS };
	}
}

export function savePlayerSettings( partial, storageOverride ) {
	const store = getStorage( storageOverride );
	if ( ! store ) return { ...DEFAULT_SETTINGS, ...partial };

	const next = { ...loadPlayerSettings( store ), ...partial };
	try {
		store.setItem( SETTINGS_KEY, JSON.stringify( next ) );
	} catch {
		// Ignore quota errors
	}
	return next;
}
