const SUPABASE_URL = 'https://wmtnxdbpduoevrymiddf.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtdG54ZGJwZHVvZXZyeW1pZGRmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4MTgyMjgsImV4cCI6MjA5ODM5NDIyOH0.pO_AMfO06Zqzif9-jm46JIaZEn76Pf2T5wwDh7y5HuU';

const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const FLOORS = ['B2', 'B1', '1F', '2F', '3F', '4F', '5F'];
const ZONES = ['A', 'B', 'C', 'D'];

let mode = null; // 'request' (from SMS) or 'job' (manual link)
let car = null;
let requestId = null;
let jobId = null;
let lastLocation = null;
let selectedFloor = '';
let selectedZone = '';

function getUrlId() {
  const parts = window.location.pathname.split('/wash/');
  return parts[1] ? parts[1].replace(/\/$/, '') : null;
}

function showView(id) {
  ['loadingView', 'notFoundView', 'expiredView', 'submittedView', 'mainView'].forEach(v => {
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
    const locationText = [floor, zone, spot].filter(Boolean).join(' ');

    if (mode === 'request') {
      // SMS flow — update parking_requests, then insert history
      await supabase
        .from('parking_requests')
        .update({ status: 'completed', submitted_location: locationText })
        .eq('id', requestId);

      await supabase.from('parking_history').insert({
        car_id: car.id,
        floor: floor,
        zone: zone,
        spot_number: spot || null,
        apartment_id: car.apartment_id,
        boss_id: car.boss_id,
        source: 'customer',
      });

      // Also update the matching wash_job for this car this week, if one exists
      const weekStart = getWeekStart();
      await supabase
        .from('wash_jobs')
        .update({ floor: floor, zone: zone, spot_number: spot || null })
        .eq('car_id', car.id)
        .eq('week_start_date', weekStart);

    } else {
      // Manual link flow — update wash_jobs directly (existing behavior)
      await supabase
        .from('wash_jobs')
        .update({ floor: floor, zone: zone, spot_number: spot || null })
        .eq('id', jobId);

      await supabase.from('parking_history').insert({
        car_id: car.id,
        floor: floor,
        zone: zone,
        spot_number: spot || null,
        apartment_id: car.apartment_id,
        source: 'customer',
      });
    }

    document.getElementById('submittedPlate').textContent = car.plate_number;
    document.getElementById('submittedModel').textContent = car.car_model;
    showView('submittedView');
  } catch (e) {
    alert('전송에 실패했습니다. 다시 시도해주세요.');
    document.getElementById('submitBtn').disabled = false;
  }
}

function getWeekStart() {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(d.setDate(diff)).toISOString().split('T')[0];
}

function useSameSpot() {
  if (!lastLocation) return;
  submitLocation(lastLocation.floor, lastLocation.zone, lastLocation.spot_number);
}

async function loadLastLocation(carId) {
  const { data: history } = await supabase
    .from('parking_history')
    .select('floor, zone, spot_number')
    .eq('car_id', carId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (history) {
    lastLocation = history;
    document.getElementById('sameSpotWrap').classList.remove('hidden');
    document.getElementById('sameSpotDesc').textContent =
      history.floor + ' · ' + history.zone + '구역' + (history.spot_number ? ' · ' + history.spot_number + '번' : '');
  }
}

async function tryLoadAsParkingRequest(id) {
  const { data: request, error } = await supabase
    .from('parking_requests')
    .select('*, cars(id, plate_number, car_model, apartment_id, boss_id)')
    .eq('id', id)
    .maybeSingle();

  if (error || !request) return false;

  requestId = request.id;
  car = request.cars;
  mode = 'request';

  if (new Date(request.expires_at) < new Date()) {
    showView('expiredView');
    return true;
  }

  if (request.status === 'completed') {
    document.getElementById('submittedPlate').textContent = car.plate_number;
    document.getElementById('submittedModel').textContent = car.car_model;
    showView('submittedView');
    return true;
  }

  await loadLastLocation(car.id);
  renderReady();
  return true;
}

async function tryLoadAsWashJob(id) {
  const { data: jobData, error } = await supabase
    .from('wash_jobs')
    .select('*, cars(id, plate_number, car_model, apartment_id)')
    .eq('id', id)
    .maybeSingle();

  if (error || !jobData) return false;

  jobId = jobData.id;
  car = jobData.cars;
  mode = 'job';

  if (jobData.floor && jobData.zone) {
    document.getElementById('submittedPlate').textContent = car.plate_number;
    document.getElementById('submittedModel').textContent = car.car_model;
    showView('submittedView');
    return true;
  }

  await loadLastLocation(car.id);
  renderReady();
  return true;
}

function renderReady() {
  document.getElementById('carPlate').textContent = car.plate_number;
  document.getElementById('carModel').textContent = car.car_model;

  renderFloors();
  renderZones();

  document.getElementById('sameSpotBtn').onclick = useSameSpot;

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

async function init() {
  const id = getUrlId();

  if (!id) {
    showView('notFoundView');
    return;
  }

  // Try as an SMS-generated request first, fall back to a manual wash_job link
  const foundAsRequest = await tryLoadAsParkingRequest(id);
  if (foundAsRequest) return;

  const foundAsJob = await tryLoadAsWashJob(id);
  if (foundAsJob) return;

  showView('notFoundView');
}

init();