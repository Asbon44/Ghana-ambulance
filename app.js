// Configuration
const firebaseConfig = {
    databaseURL: "https://ghana-ambulance-60a8d-default-rtdb.firebaseio.com/"
};

// Initialize Firebase
try {
    firebase.initializeApp(firebaseConfig);
    window.db = firebase.database();
} catch (err) {
    console.error("Firebase Init Error:", err);
}

// Global State
let map;
let driverMarker;
let patientMarker;
let routingControl;
let isOnline = false;
let currentDriverId = "AMB-GH-101";
let currentDriverLocation = { lat: 5.6037, lng: -0.1870 }; // Default Accra
let activeRequestId = null;
let hospitals = [];

// Init App
document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    initMap();
    setupEventListeners();
    fetchHospitals();
});

function checkAuth() {
    const isLoggedIn = localStorage.getItem('driverLoggedIn');
    if (isLoggedIn === 'true') {
        currentDriverId = localStorage.getItem('driverId');
        if (window.db && currentDriverId) {
            window.db.ref(`drivers/${currentDriverId}`).once('value', snap => {
                const data = snap.val();
                if (data) {
                    document.getElementById('driver-name-display').innerText = `Driver: ${data.name}`;
                }
            });
        }
        showScreen('main-screen');
    } else {
        showScreen('auth-screen');
    }
}

function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const screen = document.getElementById(screenId);
    if (screen) screen.classList.add('active');
    
    if (screenId === 'main-screen' && map) {
        setTimeout(() => map.invalidateSize(), 100);
    }
}

function initMap() {
    map = L.map('map', {
        zoomControl: false
    }).setView([currentDriverLocation.lat, currentDriverLocation.lng], 14);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    const driverIcon = L.divIcon({
        className: 'driver-marker',
        html: `<div style="background: #E03C31; width: 25px; height: 25px; border-radius: 50%; border: 3px solid white; display: flex; justify-content: center; align-items: center; box-shadow: 0 0 15px rgba(224, 60, 49, 0.8); color: white; font-size: 12px;">
                <i class="fas fa-ambulance"></i>
               </div>`,
        iconSize: [30, 30]
    });

    driverMarker = L.marker([currentDriverLocation.lat, currentDriverLocation.lng], { icon: driverIcon }).addTo(map);

    // Watch position if available
    if (navigator.geolocation) {
        navigator.geolocation.watchPosition(position => {
            currentDriverLocation.lat = position.coords.latitude;
            currentDriverLocation.lng = position.coords.longitude;
            driverMarker.setLatLng([currentDriverLocation.lat, currentDriverLocation.lng]);
            
            // Update location in Firebase if online
            if (isOnline && window.db) {
                window.db.ref(`ambulances/${currentDriverId}`).update({
                    lat: currentDriverLocation.lat,
                    lng: currentDriverLocation.lng
                });
            }
        }, err => console.warn(err), { enableHighAccuracy: true });
    }
}

function setupEventListeners() {
    // Switch to Register
    document.getElementById('show-register')?.addEventListener('click', (e) => {
        e.preventDefault();
        showScreen('register-screen');
    });

    // Switch to Login
    document.getElementById('show-login')?.addEventListener('click', (e) => {
        e.preventDefault();
        showScreen('auth-screen');
    });

    // Registration Form
    document.getElementById('register-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('reg-name').value;
        const ghCard = document.getElementById('reg-ghana-card').value;
        const license = document.getElementById('reg-license').value;
        const phone = document.getElementById('reg-phone').value;
        const edu = document.getElementById('reg-edu').value;
        const pin = document.getElementById('reg-pin').value;

        if (window.db) {
            // Check if driver already exists
            window.db.ref(`drivers/${license}`).once('value', (snap) => {
                if (snap.exists()) {
                    alert("A driver with this license number is already registered.");
                } else {
                    window.db.ref(`drivers/${license}`).set({
                        name: name,
                        ghana_card: ghCard,
                        license: license,
                        phone: phone,
                        education: edu,
                        pin: pin,
                        registered_at: Date.now()
                    }).then(() => {
                        alert("Registration Successful! You can now log in.");
                        showScreen('auth-screen');
                        e.target.reset();
                    });
                }
            });
        }
    });

    // Updated Login
    document.getElementById('login-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const id = document.getElementById('login-driver-id').value;
        const pin = document.getElementById('login-password').value;

        if (window.db) {
            window.db.ref(`drivers/${id}`).once('value', (snap) => {
                const driverData = snap.val();
                if (driverData && driverData.pin === pin) {
                    localStorage.setItem('driverLoggedIn', 'true');
                    localStorage.setItem('driverId', id);
                    currentDriverId = id;
                    document.getElementById('driver-name-display').innerText = `Driver: ${driverData.name}`;
                    
                    // Initialize ambulance status
                    window.db.ref(`ambulances/${id}`).update({
                        status: 'Offline',
                        lat: currentDriverLocation.lat,
                        lng: currentDriverLocation.lng
                    });
                    
                    showScreen('main-screen');
                } else {
                    alert("Invalid License Number or PIN.");
                }
            });
        }
    });

    document.getElementById('logout-btn')?.addEventListener('click', () => {
        setOnlineStatus(false);
        localStorage.setItem('driverLoggedIn', 'false');
        document.getElementById('sidebar')?.classList.remove('active');
        showScreen('auth-screen');
    });

    // Sidebar
    const menuBtn = document.getElementById('menu-btn');
    const sidebar = document.getElementById('sidebar');
    const closeSidebar = document.getElementById('close-sidebar');

    menuBtn?.addEventListener('click', () => sidebar?.classList.add('active'));
    closeSidebar?.addEventListener('click', () => sidebar?.classList.remove('active'));

    // Status Toggle
    document.getElementById('online-toggle')?.addEventListener('change', (e) => {
        setOnlineStatus(e.target.checked);
    });

    // Navigation Links
    document.getElementById('nav-hospitals')?.addEventListener('click', (e) => {
        e.preventDefault();
        sidebar?.classList.remove('active');
        document.getElementById('hospital-screen')?.classList.add('active');
    });

    document.getElementById('nav-register-hospital')?.addEventListener('click', (e) => {
        e.preventDefault();
        sidebar?.classList.remove('active');
        document.getElementById('register-hospital-modal')?.classList.add('active');
    });

    // Patient Picked Up Action
    document.getElementById('btn-patient-picked')?.addEventListener('click', () => {
        clearActiveMission();
        alert("Patient Picked Up! Please locate the nearest hospital.");
        document.getElementById('hospital-screen')?.classList.add('active');
    });

    // Scan for Nearest Hospital Action
    document.getElementById('btn-scan-hospitals')?.addEventListener('click', () => {
        if (hospitals.length === 0) return alert("No hospitals registered!");
        
        document.getElementById('scanning-overlay').classList.add('active');
        
        setTimeout(() => {
            document.getElementById('scanning-overlay').classList.remove('active');
            
            // Calculate distances and find nearest
            let nearest = null;
            let minDistance = Infinity;
            hospitals.forEach(h => {
                const dist = calculateDistance(currentDriverLocation.lat, currentDriverLocation.lng, h.lat, h.lng);
                if (dist < minDistance) {
                    minDistance = dist;
                    nearest = { ...h, distance: dist };
                }
            });

            if (nearest) {
                alert(`NEAREST HOSPITAL FOUND: ${nearest.name}\nDistance: ${nearest.distance.toFixed(2)} km`);
                
                // Draw route to hospital
                if (routingControl) map.removeControl(routingControl);
                routingControl = L.Routing.control({
                    waypoints: [
                        L.latLng(currentDriverLocation.lat, currentDriverLocation.lng),
                        L.latLng(nearest.lat, nearest.lng)
                    ],
                    lineOptions: {
                        styles: [{ color: '#FCD116', weight: 6, opacity: 0.8 }] // Yellow route for hospital
                    },
                    createMarker: () => null,
                    fitSelectedRoutes: true,
                    show: false
                }).addTo(map);

                document.getElementById('hospital-screen').classList.remove('active');
            }
        }, 3000);
    });

    // Register Hospital Form
    document.getElementById('btn-get-current-loc')?.addEventListener('click', () => {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(pos => {
                document.getElementById('reg-h-lat').value = pos.coords.latitude;
                document.getElementById('reg-h-lng').value = pos.coords.longitude;
            });
        }
    });

    document.getElementById('register-hospital-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('reg-h-name').value;
        const phone = document.getElementById('reg-h-phone').value;
        const lat = parseFloat(document.getElementById('reg-h-lat').value);
        const lng = parseFloat(document.getElementById('reg-h-lng').value);

        if (window.db) {
            window.db.ref('hospitals').push({
                name: name,
                phone: phone,
                lat: lat,
                lng: lng
            }).then(() => {
                alert("Hospital Registered Successfully!");
                document.getElementById('register-hospital-modal').classList.remove('active');
                e.target.reset();
            });
        }
    });

    // Send Patient Info Form
    document.getElementById('patient-info-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const hospId = document.getElementById('target-hospital-id').value;
        const age = document.getElementById('p-age').value;
        const condition = document.getElementById('p-condition').value;
        const eta = document.getElementById('p-eta').value;

        if (window.db) {
            window.db.ref(`notifications/${hospId}`).push({
                driver: currentDriverId,
                patient_age: age,
                condition: condition,
                eta_mins: eta,
                timestamp: Date.now()
            }).then(() => {
                alert("Hospital Notified!");
                document.getElementById('patient-info-modal').classList.remove('active');
                e.target.reset();
            });
        }
    });

    // Search Hospital Filter
    document.getElementById('hospital-search')?.addEventListener('input', (e) => {
        const term = e.target.value.toLowerCase();
        renderHospitals(term);
    });

    // Dispatch Actions
    document.getElementById('btn-decline')?.addEventListener('click', () => {
        if (activeRequestId && window.db) {
            // Unassign so civilian can search again
            window.db.ref(`requests/${activeRequestId}`).update({
                assigned_ambulance: null,
                status: 'Declined'
            });
        }
        document.getElementById('incoming-modal').classList.remove('active');
        activeRequestId = null;
    });

    document.getElementById('btn-accept')?.addEventListener('click', () => {
        document.getElementById('incoming-modal').classList.remove('active');
        if (activeRequestId && window.db) {
            window.db.ref(`requests/${activeRequestId}`).once('value', snap => {
                const req = snap.val();
                if (req) {
                    window.db.ref(`requests/${activeRequestId}`).update({ status: 'Accepted' });
                    window.db.ref(`ambulances/${currentDriverId}`).update({ status: 'Busy' });
                    startMission(req);
                }
            });
        }
    });
}

function setOnlineStatus(online) {
    isOnline = online;
    const textEl = document.getElementById('status-text');
    const toggleEl = document.getElementById('online-toggle');
    
    if (toggleEl) toggleEl.checked = online;

    if (online) {
        textEl.innerText = "Online";
        textEl.style.color = "var(--primary-green)";
        if (window.db) {
            window.db.ref(`ambulances/${currentDriverId}`).update({ 
                status: 'Available',
                lat: currentDriverLocation.lat,
                lng: currentDriverLocation.lng 
            });
            listenForRequests();
        }
    } else {
        textEl.innerText = "Offline";
        textEl.style.color = "var(--text-muted)";
        if (window.db) {
            window.db.ref(`ambulances/${currentDriverId}`).update({ status: 'Offline' });
            stopListeningForRequests();
        }
    }
}

// Request Listener
let requestsRef = null;
function listenForRequests() {
    if (!window.db) return;
    requestsRef = window.db.ref('requests');
    
    requestsRef.on('child_added', (snapshot) => {
        if (!isOnline) return;
        const req = snapshot.val();
        
        // If this request is assigned to ME and is pending
        if (req.assigned_ambulance === currentDriverId && req.status === 'Pending') {
            activeRequestId = snapshot.key;
            showIncomingRequest(req);
        }
    });
}

function stopListeningForRequests() {
    if (requestsRef) {
        requestsRef.off('child_added');
    }
}

function showIncomingRequest(req) {
    document.getElementById('inc-type').innerText = req.type || "Medical";
    const dist = calculateDistance(currentDriverLocation.lat, currentDriverLocation.lng, req.user_lat, req.user_lng);
    document.getElementById('inc-dist').innerText = `${dist.toFixed(2)} km`;
    document.getElementById('incoming-modal').classList.add('active');
    
    // Play a siren sound here in a real app
}

function startMission(req) {
    document.getElementById('idle-info').classList.add('hidden');
    const activeInfo = document.getElementById('active-mission-info');
    activeInfo.classList.remove('hidden');
    
    document.getElementById('mission-type').innerText = req.type || "Medical";

    const pLat = req.user_lat;
    const pLng = req.user_lng;

    // Add Patient Marker
    const patientIcon = L.divIcon({
        className: 'patient-marker',
        html: `<div style="background: #FCD116; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 10px #FCD116;"></div>`,
        iconSize: [26, 26]
    });

    if (patientMarker) map.removeLayer(patientMarker);
    patientMarker = L.marker([pLat, pLng], { icon: patientIcon }).addTo(map);

    // Draw Route
    if (routingControl) map.removeControl(routingControl);
    
    routingControl = L.Routing.control({
        waypoints: [
            L.latLng(currentDriverLocation.lat, currentDriverLocation.lng),
            L.latLng(pLat, pLng)
        ],
        lineOptions: {
            styles: [{ color: '#E03C31', weight: 6, opacity: 0.8 }]
        },
        createMarker: () => null, // Don't add default markers
        fitSelectedRoutes: true,
        show: false // Hide text instructions
    }).addTo(map);

    routingControl.on('routesfound', function(e) {
        const routes = e.routes;
        const summary = routes[0].summary;
        document.getElementById('mission-distance').innerText = `Distance: ${(summary.totalDistance / 1000).toFixed(2)} km | ETA: ${Math.round(summary.totalTime / 60)} mins`;
    });
}

function clearActiveMission() {
    if (patientMarker) map.removeLayer(patientMarker);
    if (routingControl) map.removeControl(routingControl);
    document.getElementById('active-mission-info').classList.add('hidden');
    document.getElementById('idle-info').classList.remove('hidden');
    
    if (window.db && activeRequestId) {
        window.db.ref(`requests/${activeRequestId}`).update({ status: 'Completed' });
    }
    activeRequestId = null;
    
    if (window.db) {
        window.db.ref(`ambulances/${currentDriverId}`).update({ status: 'Available' });
    }
}

// Hospitals Logic
function fetchHospitals() {
    if (!window.db) return;
    
    // Create comprehensive database of Ghana hospitals
    window.db.ref('hospitals').once('value', snap => {
        let shouldInject = false;
        
        if (!snap.exists()) {
            shouldInject = true;
        } else {
            // Check if dummy hospital exists, if so, wipe and inject real ones
            const data = snap.val();
            const hasDummy = Object.values(data).some(h => h.name === "Peace-Hill Medical Center");
            if (hasDummy) {
                window.db.ref('hospitals').remove();
                shouldInject = true;
            }
        }

        if (shouldInject) {
            const majorHospitals = [
                { name: "Korle-Bu Teaching Hospital", lat: 5.5396, lng: -0.2260, phone: "0302662054" },
                { name: "Komfo Anokye Teaching Hospital", lat: 6.6975, lng: -1.6317, phone: "0322022301" },
                { name: "Greater Accra Regional Hospital (Ridge)", lat: 5.5616, lng: -0.1987, phone: "0302228315" },
                { name: "37 Military Hospital", lat: 5.5937, lng: -0.1785, phone: "0302776111" },
                { name: "Tamale Teaching Hospital", lat: 9.3957, lng: -0.8174, phone: "0372022454" },
                { name: "Cape Coast Teaching Hospital", lat: 5.1278, lng: -1.2678, phone: "0332132009" },
                { name: "Ho Teaching Hospital", lat: 6.6111, lng: 0.4695, phone: "0362028114" },
                { name: "Effia Nkwanta Regional Hospital", lat: 4.9080, lng: -1.7455, phone: "0312046200" },
                { name: "Sunyani Regional Hospital", lat: 7.3323, lng: -2.3275, phone: "0352027351" },
                { name: "Koforidua Regional Hospital", lat: 6.0945, lng: -0.2585, phone: "0342022331" },
                { name: "Bolgatanga Regional Hospital", lat: 10.7842, lng: -0.8524, phone: "0382022271" },
                { name: "Wa Regional Hospital", lat: 10.0631, lng: -2.5027, phone: "0392022061" },
                { name: "Tema General Hospital", lat: 5.6795, lng: -0.0150, phone: "0303302695" },
                { name: "University of Ghana Medical Centre (UGMC)", lat: 5.6366, lng: -0.1843, phone: "0302550843" },
                { name: "Tarkwa Government Hospital", lat: 5.3033, lng: -1.9934, phone: "0312320436" },
                { name: "Kumasi South Regional Hospital", lat: 6.6432, lng: -1.5878, phone: "0322030044" },
                { name: "Holy Family Hospital, Techiman", lat: 7.5855, lng: -1.9360, phone: "0352091054" },
                { name: "Sogakope District Hospital", lat: 5.9961, lng: 0.5964, phone: "0362033020" },
                { name: "Lekma Hospital", lat: 5.5901, lng: -0.1119, phone: "0302815330" },
                { name: "Achimota Hospital", lat: 5.6128, lng: -0.2114, phone: "0302404022" }
            ];

            majorHospitals.forEach(hosp => {
                window.db.ref('hospitals').push(hosp);
            });
        }
    });

    window.db.ref('hospitals').on('value', snap => {
        const data = snap.val();
        if (data) {
            hospitals = Object.keys(data).map(key => ({
                id: key,
                ...data[key]
            }));
            renderHospitals('');
        }
    });
}

function renderHospitals(filterTerm) {
    const list = document.getElementById('hospital-list');
    if (!list) return;
    
    list.innerHTML = '';
    
    // Sort by distance
    const sorted = hospitals.map(h => {
        h.distance = calculateDistance(currentDriverLocation.lat, currentDriverLocation.lng, h.lat, h.lng);
        return h;
    }).sort((a, b) => a.distance - b.distance);

    const filtered = sorted.filter(h => h.name.toLowerCase().includes(filterTerm));

    filtered.forEach(h => {
        const card = document.createElement('div');
        card.className = 'hospital-card';
        card.innerHTML = `
            <h3>${h.name}</h3>
            <p><i class="fas fa-map-marker-alt"></i> ${h.distance.toFixed(2)} km away</p>
            <div class="hospital-actions">
                <a href="tel:${h.phone}" class="btn-small btn-call"><i class="fas fa-phone"></i> Call</a>
                <button class="btn-small btn-info" onclick="openPatientInfoModal('${h.id}')"><i class="fas fa-paper-plane"></i> Send Info</button>
            </div>
        `;
        list.appendChild(card);
    });

    if (filtered.length === 0) {
        list.innerHTML = `<p style="color:var(--text-muted); text-align:center;">No hospitals found.</p>`;
    }
}

window.openPatientInfoModal = function(hospitalId) {
    document.getElementById('target-hospital-id').value = hospitalId;
    document.getElementById('patient-info-modal').classList.add('active');
};

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
