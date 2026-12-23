// Vite turns the two URL templates into hashed asset references. The Python
// server exposes just these same JSON directories for the unbundled Studio.
export const mapGroups = {
  'Floor plans': {
    final_0:'Garden Annex', final_1:'Crescent House', final_2:'Atrium House', '2r1d_loss':'Switchback Workshops',
  },
  'Divided spaces': {
    fp_closed_rooms_0:'Twin Classrooms', fp_closed_rooms_1:'Offset Lofts', fp_closed_rooms_2:'Folded Studios',
    fp_closed_rooms_3:'Lightning Gallery', fp_closed_rooms_4:'Reading Alcove', fp_closed_rooms_5:'Kite Pavilion',
    fp_closed_rooms_6:'Roundhouse',
  },
  'Connected rooms': {
    fp_w_walls_0:'Compass Hall', fp_w_walls_0a:'Workshop Pair', fp_w_walls_1:'Wedge Theatre',
    fp_w_walls_2:'Central Study', fp_w_walls_3:'Craft Courtyard', fp_w_walls_4:'Exhibition Labyrinth',
    fp_w_walls_5:'Sawtooth Works', fp_w_walls_6:'Corner Retreat', fp_w_walls_7:'Split Retreat',
  },
  'Unusual outlines': {
    fp_wo_wall_0:'Maker Commons', fp_wo_wall_1:'Elbow House', fp_wo_wall_2:'Four Petals',
    fp_wo_wall_3:'Ribbon Gallery', fp_wo_wall_4:'Discovery Walk', fp_wo_wall_5:'Bridge Studios',
    fp_wo_wall_6:'Horseshoe Museum', fp_wo_wall_7:'Branch Library',
  },
  'Parallel doors': {
    'parallel/fp_closed_rooms_0':'Twin Classrooms · Parallel', 'parallel/fp_closed_rooms_2':'Folded Studios · Parallel',
    'parallel/fp_w_walls_2':'Central Study · Parallel', 'parallel/final_0':'Garden Annex · Parallel',
  },
};

export function mapURL(id) {
  if (!Object.values(mapGroups).some(group => Object.hasOwn(group,id))) throw new Error('Unknown maze map.');
  if (id.startsWith('parallel/')) {
    const name = id.slice('parallel/'.length);
    return new URL(`../assets/metric/parallel/${name}.json`,import.meta.url);
  }
  return new URL(`../assets/metric/${id}.json`,import.meta.url);
}
