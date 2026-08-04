const SUPABASE_URL = 'https://wmtnxdbpduoevrymiddf.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtdG54ZGJwZHVvZXZyeW1pZGRmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4MTgyMjgsImV4cCI6MjA5ODM5NDIyOH0.pO_AMfO06Zqzif9-jm46JIaZEn76Pf2T5wwDh7y5HuU';

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const FLOORS = ['B2', 'B1', '1F', '2F', '3F', '4F', '5F'];
const ZONES = ['A', 'B', 'C', 'D'];

let job = null;
let lastLocation = null;
let selectedFloor = '';
let selectedZone = '';

function getJobId() {
  const parts = window.location.pathname.split('/wash/');
  return parts[1] ? parts[1].replace(/\/$/, '') : null;
}

function showView(id) {
  ['loadingView', 'notFoundView', 'submittedView', 'mainView'].forEach(v => {
    document.getElementById(v).classList.toggle('hidden', v !== id);
  });
}

function renderFloors() {
  const grid = document.getElementById('floorGrid');
  grid.innerHTML = '';
  FLOORS.forEach(f => {
    const btn = document.createElement('button');
    btn.className = 'option-btn' + (selectedFloor === f ? ' active' : '');
    btn.textContent = f;
    btn.onclick = () => { selectedFloor = f; renderFloors(); };
    grid.appendChild(btn);
  });
}

function renderZones() {
  const grid = document.getElementById('zoneGrid');
  grid.innerHTML = '';
  ZONES.forEach(z => {
    const btn = document.createElement('button');
    btn.className = 'option-btn' + (selectedZone === z ? ' active' : '');
    btn.textContent = z + '구역';
    btn.onclick = () => { selectedZone = z; renderZones(); };
    grid.appendChild(btn);
  });
}

async function submitLocation(floor, zone, spot) {
  document.getElementById('submitBtn').disabled = true;
  try {
    await supabase
      .from('wash_jobs')
      .update({ floor: floor, zone: zone, spot_number: spot || null })
      .eq('id', job.id);

    await supabase.from('parking_history').insert({
      car_id: job.cars.id,
      floor: floor,
      zone: zone,
      spot_number: spot || null,
      apartment_id: job.cars.apartment_id,
      source: 'customer',
    });

    document.getElementById('submittedPlate').textContent = job.cars.plate_number;
    document.getElementById('submittedModel').textContent = job.cars.car_model;
    showView('submittedView');
  } catch (e) {
    alert('전송에 실패했습니다. 다시 시도해주세요.');
    document.getElementById('submitBtn').disabled = false;
  }
}

async function init() {
  const jobId = getJobId();

  if (!jobId) {
    showView('notFoundView');
    return;
  }

  const { data: jobData, error } = await supabase
    .from('wash_jobs')
    .select('*, cars(id, plate_number, car_model, apartment_id)')
    .eq('id', jobId)
    .single();

  if (error || !jobData) {
    showView('notFoundView');
    return;
  }

  job = jobData;

  if (job.floor && job.zone) {
    document.getElementById('submittedPlate').textContent = job.cars.plate_number;
    document.getElementById('submittedModel').textContent = job.cars.car_model;
    showView('submittedView');
    return;
  }

  const { data: history } = await supabase
    .from('parking_history')
    .select('floor, zone, spot_number')
    .eq('car_id', job.cars.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (history) {
    lastLocation = history;
    document.getElementById('sameSpotWrap').classList.remove('hidden');
    document.getElementById('sameSpotDesc').textContent =
      history.floor + ' · ' + history.zone + '구역' + (history.spot_number ? ' · ' + history.spot_number + '번' : '');
  }

  document.getElementById('carPlate').textContent = job.cars.plate_number;
  document.getElementById('carModel').textContent = job.cars.car_model;

  renderFloors();
  renderZones();

  document.getElementById('sameSpotBtn').onclick = () => {
    if (lastLocation) submitLocation(lastLocation.floor, lastLocation.zone, lastLocation.spot_number);
  };

  document.getElementById('submitBtn').onclick = () => {
    if (!selectedFloor || !selectedZone) {
      alert('층과 구역을 선택해주세요');
      return;
    }
    const spot = document.getElementById('spotInput').value;
    submitLocation(selectedFloor, selectedZone, spot);
  };

  showView('mainView');
}

init();